using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Serialization;
using DistroLedger.Api;
using DistroLedger.Api.Auth;
using DistroLedger.Infrastructure;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace DistroLedger.Tests;

public class AdminPanelIntegrationTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _factory;
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
    };

    public AdminPanelIntegrationTests(ApiFactory factory) => _factory = factory;

    // ---- helpers ----
    private static string Unique(string prefix) => $"{prefix}-{Guid.NewGuid():N}"[..(prefix.Length + 9)];

    private static async Task<HttpClient> LoginAdminAsync(ApiFactory factory, string username, string password)
    {
        var client = factory.CreateClient();
        var res = await client.PostAsJsonAsync("/api/admin/login", new { username, password });
        res.EnsureSuccessStatusCode();
        var auth = await res.Content.ReadFromJsonAsync<AdminAuthResponse>(Json);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth!.Token);
        return client;
    }

    private Task<HttpClient> ConfigAdminAsync() => LoginAdminAsync(_factory, "admin", ApiFactory.AdminPassword);

    private static async Task<AdminCredentials> CreateDbAdminAsync(HttpClient admin, string username, string? password)
    {
        var res = await admin.PostAsJsonAsync("/api/admin/admins", new { username, password });
        res.EnsureSuccessStatusCode();
        return (await res.Content.ReadFromJsonAsync<AdminCredentials>(Json))!;
    }

    private static HttpClient WithToken(HttpClient client, string token)
    {
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return client;
    }

    private async Task<(Guid Id, string Slug, HttpClient Client)> OnboardAsync(string slug)
    {
        var client = _factory.CreateClient();
        var res = await client.PostAsJsonAsync("/api/onboarding", new
        {
            name = slug + " co", slug, password = "secret123", themeColor = "#0A84FF",
            currencyCode = "PKR", currencySymbol = "Rs", taxIdLabel = "NTN #", invoicePrefix = "INV",
        });
        res.EnsureSuccessStatusCode();
        var auth = (await res.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        return (auth.Company.Id, slug, WithToken(client, auth.Token));
    }

    private static async Task<Guid> AddCustomerAsync(HttpClient tenant, string name)
    {
        var res = await tenant.PostAsJsonAsync("/api/customers", new { name, city = "Lahore" });
        res.EnsureSuccessStatusCode();
        return (await res.Content.ReadFromJsonAsync<CustomerDto>(Json))!.Id;
    }

    private static async Task AddSaleAsync(HttpClient tenant, Guid customerId, decimal amount, decimal paid)
    {
        var res = await tenant.PostAsJsonAsync("/api/sales", new
        {
            date = DateTime.UtcNow.Date.ToString("yyyy-MM-dd"), customerId, amount, amountPaid = paid,
            paymentStatus = paid == 0 ? "Unpaid" : "Partial",
        });
        res.EnsureSuccessStatusCode();
    }

    // ---- DB-backed admin login ----
    [Fact]
    public async Task Db_admin_can_log_in_case_insensitively_and_bad_password_is_401()
    {
        var config = await ConfigAdminAsync();
        var username = Unique("ops");
        await CreateDbAdminAsync(config, username, "correct-horse-1");

        var admin = await LoginAdminAsync(_factory, username.ToUpperInvariant(), "correct-horse-1");
        var me = await admin.GetFromJsonAsync<JsonElement>("/api/admin/me", Json);
        Assert.Equal(username, me.GetProperty("username").GetString());
        Assert.False(me.GetProperty("isConfigAdmin").GetBoolean());

        var bad = await _factory.CreateClient().PostAsJsonAsync("/api/admin/login",
            new { username, password = "wrong-password" });
        Assert.Equal(HttpStatusCode.Unauthorized, bad.StatusCode);

        var list = await admin.GetFromJsonAsync<PlatformAdminDto[]>("/api/admin/admins", Json);
        var mine = Assert.Single(list!, a => a.Username == username);
        Assert.True(mine.IsYou);
        Assert.NotNull(mine.LastLoginAt);
    }

    [Fact]
    public async Task Deleted_db_admin_token_stops_working()
    {
        var config = await ConfigAdminAsync();
        var creds = await CreateDbAdminAsync(config, Unique("gone"), null);
        Assert.True(creds.Password.Length >= 10);
        var admin = await LoginAdminAsync(_factory, creds.Username, creds.Password);

        (await config.DeleteAsync($"/api/admin/admins/{creds.Admin.Id}")).EnsureSuccessStatusCode();

        Assert.Equal(HttpStatusCode.Unauthorized, (await admin.GetAsync("/api/admin/me")).StatusCode);
    }

    // ---- Suspension ----
    [Fact]
    public async Task Suspended_company_cannot_log_in_and_existing_token_is_rejected_until_unsuspended()
    {
        var (id, slug, tenant) = await OnboardAsync(Unique("susp"));
        var admin = await ConfigAdminAsync();
        Assert.Equal(HttpStatusCode.OK, (await tenant.GetAsync("/api/settings")).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await admin.PostAsync($"/api/admin/companies/{id}/suspend", null)).StatusCode);

        var blocked = await tenant.GetAsync("/api/settings");
        Assert.Equal(HttpStatusCode.Forbidden, blocked.StatusCode);
        var login = await _factory.CreateClient().PostAsJsonAsync("/api/auth/login", new { slug, password = "secret123" });
        Assert.Equal(HttpStatusCode.Forbidden, login.StatusCode);
        Assert.Contains("suspended", (await login.Content.ReadAsStringAsync()).ToLowerInvariant());

        // Admin tokens are unaffected.
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync($"/api/admin/companies/{id}")).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await admin.PostAsync($"/api/admin/companies/{id}/unsuspend", null)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await tenant.GetAsync("/api/settings")).StatusCode);
        var relogin = await _factory.CreateClient().PostAsJsonAsync("/api/auth/login", new { slug, password = "secret123" });
        Assert.Equal(HttpStatusCode.OK, relogin.StatusCode);

        var detail = await admin.GetFromJsonAsync<CompanyDetailDto>($"/api/admin/companies/{id}", Json);
        Assert.False(detail!.IsSuspended);
        Assert.NotNull(detail.LastLoginAt);
    }

    // ---- Impersonation ----
    [Fact]
    public async Task Impersonate_returns_a_short_lived_working_tenant_token_and_refuses_suspended()
    {
        var (id, slug, _) = await OnboardAsync(Unique("imp"));
        var admin = await ConfigAdminAsync();

        var res = await admin.PostAsync($"/api/admin/companies/{id}/impersonate", null);
        res.EnsureSuccessStatusCode();
        var auth = (await res.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        Assert.Equal(slug, auth.Company.Slug);
        Assert.True(auth.ExpiresAt <= DateTime.UtcNow.AddHours(1).AddMinutes(1));

        var jwt = new JwtSecurityTokenHandler().ReadJwtToken(auth.Token);
        Assert.Equal("admin", jwt.Claims.Single(c => c.Type == "impersonatedBy").Value);

        var asTenant = WithToken(_factory.CreateClient(), auth.Token);
        var settings = await asTenant.GetFromJsonAsync<TenantDto>("/api/settings", Json);
        Assert.Equal(id, settings!.Id);

        (await admin.PostAsync($"/api/admin/companies/{id}/suspend", null)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsync($"/api/admin/companies/{id}/impersonate", null)).StatusCode);
    }

    // ---- Copy customers ----
    [Fact]
    public async Task Copy_customers_copies_customers_only_skips_existing_names_and_is_idempotent()
    {
        var (sourceId, _, source) = await OnboardAsync(Unique("src"));
        var (targetId, _, target) = await OnboardAsync(Unique("dst"));
        var alpha = await AddCustomerAsync(source, "Alpha Mart");
        await AddCustomerAsync(source, "Beta Store");
        await AddSaleAsync(source, alpha, 500m, 0m);
        await AddCustomerAsync(target, "alpha mart");   // same name, different case

        var admin = await ConfigAdminAsync();
        var url = $"/api/admin/companies/{targetId}/copy-customers";

        var first = await admin.PostAsJsonAsync(url, new { sourceCompanyId = sourceId });
        first.EnsureSuccessStatusCode();
        Assert.Equal(new CopyCustomersResult(1, 1), await first.Content.ReadFromJsonAsync<CopyCustomersResult>(Json));

        var second = await admin.PostAsJsonAsync(url, new { sourceCompanyId = sourceId });
        Assert.Equal(new CopyCustomersResult(0, 2), await second.Content.ReadFromJsonAsync<CopyCustomersResult>(Json));

        var detail = await admin.GetFromJsonAsync<CompanyDetailDto>($"/api/admin/companies/{targetId}", Json);
        Assert.Equal(2, detail!.Customers);
        Assert.Equal(0, detail.Sales);

        Assert.Equal(HttpStatusCode.BadRequest,
            (await admin.PostAsJsonAsync(url, new { sourceCompanyId = targetId })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,
            (await admin.PostAsJsonAsync(url, new { sourceCompanyId = Guid.NewGuid() })).StatusCode);
    }

    // ---- Delete ----
    [Fact]
    public async Task Delete_company_with_customers_and_sales_removes_everything()
    {
        var (id, _, tenant) = await OnboardAsync(Unique("del"));
        var customer = await AddCustomerAsync(tenant, "Doomed Mart");
        await AddSaleAsync(tenant, customer, 250m, 100m);

        var admin = await ConfigAdminAsync();
        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/admin/companies/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync($"/api/admin/companies/{id}")).StatusCode);

        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(0, await db.Sales.IgnoreQueryFilters().CountAsync(s => s.TenantId == id));
        Assert.Equal(0, await db.Customers.IgnoreQueryFilters().CountAsync(c => c.TenantId == id));
        Assert.Equal(0, await db.InvoiceCounters.CountAsync(c => c.TenantId == id));
    }

    // ---- List / detail / edit / stats / activity ----
    [Fact]
    public async Task List_detail_stats_and_edit_reflect_company_data()
    {
        var (id, _, tenant) = await OnboardAsync(Unique("agg"));
        var customer = await AddCustomerAsync(tenant, "Gamma Pharmacy");
        await AddSaleAsync(tenant, customer, 1000m, 400m);
        var (_, takenSlug, _) = await OnboardAsync(Unique("taken"));
        var admin = await ConfigAdminAsync();

        var list = await admin.GetFromJsonAsync<CompanyAdminDto[]>("/api/admin/companies", Json);
        var row = Assert.Single(list!, c => c.Id == id);
        Assert.Equal((1, 1, 1000m, 600m), (row.Customers, row.Sales, row.SalesTotal, row.Outstanding));
        Assert.NotNull(row.LastSaleAt);

        var detail = await admin.GetFromJsonAsync<CompanyDetailDto>($"/api/admin/companies/{id}", Json);
        Assert.Equal(12, detail!.Monthly.Count);
        Assert.Equal(1000m, detail.Monthly[^1].Total);
        var recent = Assert.Single(detail.RecentSales);
        Assert.Equal("Gamma Pharmacy", recent.CustomerName);

        var stats = await admin.GetFromJsonAsync<AdminStatsDto>("/api/admin/stats", Json);
        Assert.True(stats!.Companies >= 2 && stats.Sales >= 1 && stats.SalesTotal30d >= 1000m);

        object Edit(string slug) => new
        {
            name = "Renamed Co", slug, themeColor = "#112233", currencyCode = "USD", currencySymbol = "$",
            taxIdLabel = "Tax ID", invoicePrefix = "RC", address = "1 Main St", phone = "123", city = "Karachi",
        };
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PutAsJsonAsync($"/api/admin/companies/{id}", Edit(takenSlug))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync($"/api/admin/companies/{id}", Edit("Bad Slug"))).StatusCode);

        var newSlug = Unique("renamed");
        var edited = await admin.PutAsJsonAsync($"/api/admin/companies/{id}", Edit(newSlug));
        edited.EnsureSuccessStatusCode();
        var after = (await edited.Content.ReadFromJsonAsync<CompanyDetailDto>(Json))!;
        Assert.Equal((newSlug, "Renamed Co", "USD", "Karachi"), (after.Slug, after.Name, after.CurrencyCode, after.City));
        var login = await _factory.CreateClient().PostAsJsonAsync("/api/auth/login", new { slug = newSlug, password = "secret123" });
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);

        var activity = await admin.GetFromJsonAsync<PagedResult<AuditLogEntryDto>>("/api/admin/activity?pageSize=500", Json);
        Assert.Empty(activity!.Items);
        Assert.Equal(100, activity.PageSize);
    }

    [Fact]
    public async Task Reset_password_uses_given_password_and_rejects_short_ones()
    {
        var (id, slug, _) = await OnboardAsync(Unique("rst"));
        var admin = await ConfigAdminAsync();
        var url = $"/api/admin/companies/{id}/reset-password";

        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync(url, new { password = "short" })).StatusCode);

        var res = await admin.PostAsJsonAsync(url, new { password = "chosen-pass-1" });
        res.EnsureSuccessStatusCode();
        Assert.Equal("chosen-pass-1", (await res.Content.ReadFromJsonAsync<CompanyCredentials>(Json))!.Password);
        var login = await _factory.CreateClient().PostAsJsonAsync("/api/auth/login", new { slug, password = "chosen-pass-1" });
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
    }

    [Fact]
    public async Task Create_company_rejects_invalid_fields_with_field_errors_and_defaults_to_house_accent()
    {
        var admin = await ConfigAdminAsync();
        async Task AssertFieldError(object body, string field)
        {
            var res = await admin.PostAsJsonAsync("/api/admin/companies", body);
            Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
            var errors = (await res.Content.ReadFromJsonAsync<JsonElement>(Json)).GetProperty("errors");
            Assert.Contains(errors.EnumerateObject(), p => p.Name.Equals(field, StringComparison.OrdinalIgnoreCase));
        }

        var slug = Unique("val");
        await AssertFieldError(new { name = new string('n', 300), slug }, "name");
        await AssertFieldError(new { name = "   ", slug }, "name");
        await AssertFieldError(new { name = "Ok", slug = new string('h', 106) }, "slug");
        await AssertFieldError(new { name = "Ok", slug = "bad handle!" }, "slug");
        await AssertFieldError(new { name = "Ok", slug, currencyCode = new string('C', 30) }, "currencyCode");
        await AssertFieldError(new { name = "Ok", slug, themeColor = "red; background:url(x)" }, "themeColor");
        await AssertFieldError(new { name = "Ok", slug, password = "abc" }, "password");
        await AssertFieldError(new { name = "Ok", slug, password = "  abcdefg  " }, "password");   // 7 once trimmed

        var res = await admin.PostAsJsonAsync("/api/admin/companies", new { name = "  Valid Co  ", slug = " " + slug.ToUpperInvariant() });
        res.EnsureSuccessStatusCode();
        var creds = (await res.Content.ReadFromJsonAsync<CompanyCredentials>(Json))!;
        Assert.Equal(slug, creds.Slug);
        var detail = await admin.GetFromJsonAsync<CompanyDetailDto>($"/api/admin/companies/{creds.Company.Id}", Json);
        Assert.Equal("Valid Co", detail!.Name);
        Assert.Equal("#17613F", detail.ThemeColor);
    }

    [Fact]
    public async Task Reset_password_is_stored_exactly_as_sent_including_edge_spaces()
    {
        var (id, slug, _) = await OnboardAsync(Unique("spc"));
        var admin = await ConfigAdminAsync();

        var res = await admin.PostAsJsonAsync($"/api/admin/companies/{id}/reset-password", new { password = "spaced-pass-1 " });
        res.EnsureSuccessStatusCode();
        Assert.Equal("spaced-pass-1 ", (await res.Content.ReadFromJsonAsync<CompanyCredentials>(Json))!.Password);

        var anon = _factory.CreateClient();
        Assert.Equal(HttpStatusCode.OK,
            (await anon.PostAsJsonAsync("/api/auth/login", new { slug, password = "spaced-pass-1 " })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await anon.PostAsJsonAsync("/api/auth/login", new { slug, password = "spaced-pass-1" })).StatusCode);
    }

    // ---- Own password ----
    [Fact]
    public async Task Db_admin_can_change_own_password_and_config_admin_cannot()
    {
        var config = await ConfigAdminAsync();
        var username = Unique("pwd");
        await CreateDbAdminAsync(config, username, "first-password");
        var admin = await LoginAdminAsync(_factory, username, "first-password");

        var wrong = await admin.PostAsJsonAsync("/api/admin/me/password",
            new { currentPassword = "not-it-at-all", newPassword = "second-password" });
        Assert.Equal(HttpStatusCode.BadRequest, wrong.StatusCode);

        var tooShort = await admin.PostAsJsonAsync("/api/admin/me/password",
            new { currentPassword = "first-password", newPassword = "short" });
        Assert.Equal(HttpStatusCode.BadRequest, tooShort.StatusCode);

        // All spaces is too short once trimmed, with a readable message (not "'New Password' must not be empty").
        var spaces = await admin.PostAsJsonAsync("/api/admin/me/password",
            new { currentPassword = "first-password", newPassword = new string(' ', 10) });
        Assert.Equal(HttpStatusCode.BadRequest, spaces.StatusCode);
        var message = (await spaces.Content.ReadFromJsonAsync<JsonElement>(Json))
            .GetProperty("errors").EnumerateObject().Single().Value[0].GetString();
        Assert.Equal("New password must be at least 10 characters (not counting spaces at the ends).", message);

        var ok = await admin.PostAsJsonAsync("/api/admin/me/password",
            new { currentPassword = "first-password", newPassword = "second-password" });
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        var fresh = (await ok.Content.ReadFromJsonAsync<AdminAuthResponse>(Json))!;

        // The password change revokes the old token; the returned one works.
        Assert.Equal(HttpStatusCode.Unauthorized, (await admin.GetAsync("/api/admin/me")).StatusCode);
        Assert.Equal(HttpStatusCode.OK,
            (await WithToken(_factory.CreateClient(), fresh.Token).GetAsync("/api/admin/me")).StatusCode);

        var anon = _factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await anon.PostAsJsonAsync("/api/admin/login", new { username, password = "first-password" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK,
            (await anon.PostAsJsonAsync("/api/admin/login", new { username, password = "second-password" })).StatusCode);

        var cfg = await config.PostAsJsonAsync("/api/admin/me/password",
            new { currentPassword = ApiFactory.AdminPassword, newPassword = "whatever-long-1" });
        Assert.Equal(HttpStatusCode.Conflict, cfg.StatusCode);
    }

    // ---- Token revocation / scope ----
    [Fact]
    public async Task Company_and_impersonation_tokens_cannot_use_admin_routes()
    {
        var (id, _, tenant) = await OnboardAsync(Unique("scope"));
        var admin = await ConfigAdminAsync();
        var imp = (await (await admin.PostAsync($"/api/admin/companies/{id}/impersonate", null))
            .Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        var impClient = WithToken(_factory.CreateClient(), imp.Token);

        foreach (var client in new[] { tenant, impClient })
        {
            Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/admin/companies")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsync($"/api/admin/companies/{id}/impersonate", null)).StatusCode);
        }
    }

    [Fact]
    public async Task Reset_password_revokes_existing_company_tokens()
    {
        var (id, slug, tenant) = await OnboardAsync(Unique("revoke"));
        var admin = await ConfigAdminAsync();
        Assert.Equal(HttpStatusCode.OK, (await tenant.GetAsync("/api/settings")).StatusCode);

        var reset = await admin.PostAsJsonAsync($"/api/admin/companies/{id}/reset-password", new { password = "brand-new-pw" });
        reset.EnsureSuccessStatusCode();

        Assert.Equal(HttpStatusCode.Unauthorized, (await tenant.GetAsync("/api/settings")).StatusCode);
        var login = await _factory.CreateClient().PostAsJsonAsync("/api/auth/login", new { slug, password = "brand-new-pw" });
        login.EnsureSuccessStatusCode();
        var auth = (await login.Content.ReadFromJsonAsync<AuthResponse>(Json))!;
        Assert.Equal(HttpStatusCode.OK,
            (await WithToken(_factory.CreateClient(), auth.Token).GetAsync("/api/settings")).StatusCode);
    }

    // ---- Per-account lockout ----
    [Fact]
    public async Task Eleventh_failed_login_is_locked_out_per_account_and_success_clears_the_count()
    {
        var (_, locked, _) = await OnboardAsync(Unique("lock"));
        var (_, other, _) = await OnboardAsync(Unique("other"));
        var (_, cleared, _) = await OnboardAsync(Unique("clear"));
        var anon = _factory.CreateClient();
        Task<HttpResponseMessage> Login(string slug, string password) =>
            anon.PostAsJsonAsync("/api/auth/login", new { slug, password });

        for (var i = 0; i < 10; i++)
            Assert.Equal(HttpStatusCode.Unauthorized, (await Login(locked, "wrong-pass")).StatusCode);
        var eleventh = await Login(locked, "secret123");   // even the right password
        Assert.Equal(HttpStatusCode.TooManyRequests, eleventh.StatusCode);
        Assert.Contains("Too many attempts", await eleventh.Content.ReadAsStringAsync());

        Assert.Equal(HttpStatusCode.OK, (await Login(other, "secret123")).StatusCode);

        for (var i = 0; i < 9; i++) await Login(cleared, "wrong-pass");
        Assert.Equal(HttpStatusCode.OK, (await Login(cleared, "secret123")).StatusCode);
        for (var i = 0; i < 9; i++)
            Assert.Equal(HttpStatusCode.Unauthorized, (await Login(cleared, "wrong-pass")).StatusCode);

        // Admin accounts are keyed separately.
        var adminName = Unique("lockadm");
        for (var i = 0; i < 10; i++)
            await anon.PostAsJsonAsync("/api/admin/login", new { username = adminName, password = "nope" });
        Assert.Equal(HttpStatusCode.TooManyRequests,
            (await anon.PostAsJsonAsync("/api/admin/login", new { username = adminName, password = "nope" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK,
            (await anon.PostAsJsonAsync("/api/admin/login", new { username = "admin", password = ApiFactory.AdminPassword })).StatusCode);
    }

    // ---- Admin deletion guards (own factory: needs an exact admin count) ----
    [Fact]
    public async Task Cannot_delete_last_admin_or_yourself()
    {
        using var factory = new ApiFactory();
        var config = await LoginAdminAsync(factory, "admin", ApiFactory.AdminPassword);

        var first = await CreateDbAdminAsync(config, "first-admin", "first-admin-pw");
        var lastRes = await config.DeleteAsync($"/api/admin/admins/{first.Admin.Id}");
        Assert.Equal(HttpStatusCode.Conflict, lastRes.StatusCode);

        var second = await CreateDbAdminAsync(config, "second-admin", null);
        var firstClient = await LoginAdminAsync(factory, "first-admin", "first-admin-pw");

        Assert.Equal(HttpStatusCode.Conflict, (await firstClient.DeleteAsync($"/api/admin/admins/{first.Admin.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await firstClient.DeleteAsync($"/api/admin/admins/{second.Admin.Id}")).StatusCode);

        // With DB admins present, an unknown login is 401 (never 503).
        var anon = await factory.CreateClient().PostAsJsonAsync("/api/admin/login", new { username = "nobody", password = "x" });
        Assert.Equal(HttpStatusCode.Unauthorized, anon.StatusCode);
    }
}

public class LoginRateLimitTests
{
    [Fact]
    public async Task Login_endpoints_return_429_after_the_limit()
    {
        using var factory = new ApiFactory().WithWebHostBuilder(b => b.UseSetting("RateLimiting:LoginPermitLimit", "3"));
        var client = factory.CreateClient();

        for (var i = 0; i < 3; i++)
        {
            var res = await client.PostAsJsonAsync("/api/auth/login", new { slug = "nobody", password = "wrong-pass" });
            Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
        }
        var limited = await client.PostAsJsonAsync("/api/auth/login", new { slug = "nobody", password = "wrong-pass" });
        Assert.Equal(HttpStatusCode.TooManyRequests, limited.StatusCode);

        // Admin login shares the policy, and the same client key is already exhausted.
        var admin = await client.PostAsJsonAsync("/api/admin/login", new { username = "admin", password = "x" });
        Assert.Equal(HttpStatusCode.TooManyRequests, admin.StatusCode);
    }

    [Fact]
    public async Task Ip_limiter_keys_on_the_left_most_forwarded_for_entry()
    {
        using var factory = new ApiFactory().WithWebHostBuilder(b => b.UseSetting("RateLimiting:LoginPermitLimit", "2"));
        var client = factory.CreateClient();
        Task<HttpResponseMessage> Login(string xff)
        {
            var req = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login")
            {
                Content = JsonContent.Create(new { slug = "nobody", password = "wrong-pass" }),
            };
            req.Headers.Add("X-Forwarded-For", xff);
            return client.SendAsync(req);
        }

        await Login("1.1.1.1, 10.0.0.1");
        await Login("1.1.1.1, 10.0.0.1");
        Assert.Equal(HttpStatusCode.TooManyRequests, (await Login("1.1.1.1, 10.0.0.1")).StatusCode);
        // Same proxy (right-most), different client: its own bucket.
        Assert.Equal(HttpStatusCode.Unauthorized, (await Login("2.2.2.2, 10.0.0.1")).StatusCode);
    }
}

public class AuditActorTests
{
    private static ClaimsPrincipal User(params (string Type, string Value)[] claims) =>
        new(new ClaimsIdentity(claims.Select(c => new Claim(c.Type, c.Value)), "test"));

    [Fact]
    public void Actor_describes_admins_companies_and_impersonation()
    {
        var config = new AdminOptions { Username = "root" };
        Assert.Equal("", AuditActor.For(null, config));
        Assert.Equal("", AuditActor.For(new ClaimsPrincipal(new ClaimsIdentity()), config));
        Assert.Equal("admin:ops", AuditActor.For(
            User((AuthClaims.IsAdmin, "true"), (AuthClaims.AdminUsername, "ops")), config));
        Assert.Equal("admin:root", AuditActor.For(User((AuthClaims.IsAdmin, "true")), config));
        Assert.Equal("company:acme", AuditActor.For(
            User((AuthClaims.TenantId, Guid.NewGuid().ToString()), (AuthClaims.Slug, "acme")), config));
        Assert.Equal("admin:ops as acme", AuditActor.For(
            User((AuthClaims.Slug, "acme"), (AuthClaims.ImpersonatedBy, "ops")), config));
    }
}
