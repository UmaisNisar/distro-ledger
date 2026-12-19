using System.Text;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using DistroLedger.Api;
using DistroLedger.Api.Auth;
using DistroLedger.Api.Endpoints;
using DistroLedger.Api.Services;
using DistroLedger.Infrastructure;
using FluentValidation;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

// One-off CLI: `dotnet run -- hash-password <password>` prints a PasswordHasher hash (for seeding a
// PlatformAdmins row by hand) and exits before the web host is built.
if (args is ["hash-password", var plain])
{
    Console.WriteLine(new PasswordHasher().Hash(plain));
    return;
}

var builder = WebApplication.CreateBuilder(args);

// ---- Config ----
var connectionString = ConnectionStringHelper.Normalize(
    builder.Configuration.GetConnectionString("Postgres")
    ?? builder.Configuration["ConnectionStrings:Postgres"]
    ?? builder.Configuration["DATABASE_URL"]);

var jwtSection = builder.Configuration.GetSection(JwtOptions.SectionName);
var jwt = jwtSection.Get<JwtOptions>() ?? new JwtOptions();
if (string.IsNullOrWhiteSpace(jwt.Secret))
    jwt.Secret = builder.Configuration["Jwt:Secret"] ?? "dev-only-insecure-secret-change-me-please-change-in-prod";
// Bind config, then ensure the resolved secret (incl. fallback) is what IOptions serves,
// so TokenService (signing) and JwtBearer (validation) always use the SAME key.
builder.Services.Configure<JwtOptions>(jwtSection);
builder.Services.PostConfigure<JwtOptions>(o =>
{
    if (string.IsNullOrWhiteSpace(o.Secret)) o.Secret = jwt.Secret;
});

// Platform-admin credentials (you).
builder.Services.Configure<AdminOptions>(builder.Configuration.GetSection(AdminOptions.SectionName));

// ---- JSON: serialize enums as strings ----
builder.Services.ConfigureHttpJsonOptions(o =>
    o.SerializerOptions.Converters.Add(new JsonStringEnumConverter()));

// ---- Database ----
// Skipped under the "Testing" environment so integration tests register their own provider.
// UseInMemoryDb=true runs a zero-dependency local demo (no Postgres needed).
var isTesting = builder.Environment.IsEnvironment("Testing");
var useInMemory = builder.Configuration.GetValue("UseInMemoryDb", false);
if (!isTesting)
{
    if (useInMemory)
    {
        builder.Services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase("distroledger-demo"));
    }
    else
    {
        var effectiveConn = string.IsNullOrWhiteSpace(connectionString)
            ? "Host=localhost;Database=distroledger;Username=postgres;Password=postgres"
            : connectionString;
        // The interceptor stamps app.actor on every connection for the DB audit trail.
        builder.Services.AddDbContext<AppDbContext>((sp, o) => o.UseNpgsql(effectiveConn)
            .AddInterceptors(sp.GetRequiredService<AuditActorInterceptor>()));
    }
}

// ---- Tenant resolution + app services ----
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<ITenantProvider, TenantProvider>();
builder.Services.AddScoped<InvoiceNumberService>();
builder.Services.AddSingleton<PasswordHasher>();
builder.Services.AddSingleton<TokenService>();
builder.Services.AddMemoryCache();
builder.Services.AddSingleton<TenantAuthCache>();
builder.Services.AddSingleton<LoginLockout>();
builder.Services.AddSingleton<AuditActorInterceptor>();
builder.Services.AddValidatorsFromAssemblyContaining<OnboardingRequestValidator>();

// ---- Auth ----
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(o =>
    {
        o.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            ValidIssuer = jwt.Issuer,
            ValidAudience = jwt.Audience,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwt.Secret))
        };
    });
builder.Services.AddAuthorization(o =>
    o.AddPolicy(AuthClaims.AdminPolicy, p => p.RequireClaim(AuthClaims.IsAdmin, "true")));

// ---- Rate limiting: login endpoints (company + admin) ----
// Coarse flood brake: fixed window per client IP (RateLimiting:LoginPermitLimit, default 60/min).
// The real protection is per-account lockout (LoginLockout). Tests raise this limit because all
// test clients share one in-process "IP".
var loginPermitLimit = builder.Configuration.GetValue("RateLimiting:LoginPermitLimit", 60);
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.AddPolicy(LoginRateLimit.PolicyName, context =>
        RateLimitPartition.GetFixedWindowLimiter(LoginRateLimit.ClientKey(context), _ =>
            new FixedWindowRateLimiterOptions
            {
                PermitLimit = loginPermitLimit,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0,
            }));
});

// ---- CORS ----
var origins = (builder.Configuration["AllowedOrigins"] ?? "http://localhost:5173")
    .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
builder.Services.AddCors(o => o.AddPolicy("web", p =>
    p.WithOrigins(origins).AllowAnyHeader().AllowAnyMethod()));

builder.Services.AddOpenApi();

var app = builder.Build();

// ---- Database init on startup ----
if (!isTesting)
{
    using var scope = app.Services.CreateScope();
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    if (useInMemory)
    {
        // Local demo: build schema from the model and seed sample data.
        db.Database.EnsureCreated();
        DemoSeeder.Seed(db, scope.ServiceProvider.GetRequiredService<PasswordHasher>());
    }
    else if (!string.IsNullOrWhiteSpace(connectionString) &&
             builder.Configuration.GetValue("RunMigrations", true) &&
             db.Database.IsRelational())
    {
        // Self-provision a fresh Neon/Postgres DB.
        db.Database.Migrate();
    }
}

app.UseCors("web");
app.UseAuthentication();
app.UseTenantTokenCheck();
app.UseAuthorization();
app.UseRateLimiter();

app.MapOpenApi();
app.MapGet("/", () => Results.Ok(new { service = "DistroLedger API", status = "ok" }));
app.MapGet("/health", () => Results.Ok(new { status = "healthy" }));

app.MapAuthEndpoints();
app.MapAdminEndpoints();
app.MapCustomerEndpoints();
app.MapSaleEndpoints();
app.MapDashboardEndpoints();
app.MapReceivablesEndpoints();
app.MapImportExportEndpoints();

app.Run();

// Exposed for WebApplicationFactory in tests.
public partial class Program { }
