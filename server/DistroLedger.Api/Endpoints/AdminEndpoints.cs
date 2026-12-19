using System.Data.Common;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using DistroLedger.Api.Auth;
using DistroLedger.Domain;
using DistroLedger.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace DistroLedger.Api.Endpoints;

/// <summary>
/// Platform-admin API: login, admin accounts, platform stats and the audit feed.
/// Company management lives in <see cref="AdminCompanyEndpoints"/>.
/// </summary>
public static class AdminEndpoints
{
    // Verified against when the username is unknown, so response time does not reveal which
    // usernames exist.
    private static readonly Lazy<string> DummyHash = new(() => new PasswordHasher().Hash(Guid.NewGuid().ToString()));

    public static void MapAdminEndpoints(this IEndpointRouteBuilder app)
    {
        // ---- Admin login (DB admins first; config admin as fallback when its password is set) ----
        app.MapPost("/api/admin/login", async (
            AdminLoginRequest req, AppDbContext db, IOptions<AdminOptions> opts,
            PasswordHasher hasher, TokenService tokens, LoginLockout lockout, CancellationToken ct) =>
        {
            var username = (req.Username ?? "").Trim().ToLowerInvariant();
            var password = req.Password ?? "";
            var account = LoginLockout.AdminKey(username);
            if (lockout.IsLockedOut(account))
                return Results.Json(new { message = LoginLockout.Message }, statusCode: StatusCodes.Status429TooManyRequests);

            IResult Fail()
            {
                lockout.RecordFailure(account);
                return Results.Unauthorized();
            }

            var admin = username.Length == 0 ? null
                : await db.PlatformAdmins.FirstOrDefaultAsync(a => a.Username == username, ct);
            if (admin is not null)
            {
                if (!hasher.Verify(password, admin.PasswordHash)) return Fail();
                lockout.Reset(account);
                admin.LastLoginAt = DateTime.UtcNow;
                await db.SaveChangesAsync(ct);
                return Results.Ok(IssueToken(tokens, admin));
            }

            hasher.Verify(password, DummyHash.Value);

            var config = opts.Value;
            if (!string.IsNullOrWhiteSpace(config.Password))
            {
                var ok = string.Equals(username, config.Username, StringComparison.OrdinalIgnoreCase)
                         && CryptographicOperations.FixedTimeEquals(
                             Encoding.UTF8.GetBytes(password), Encoding.UTF8.GetBytes(config.Password));
                if (!ok) return Fail();
                lockout.Reset(account);
                var (token, expires) = tokens.CreateAdmin(config.Username);
                return Results.Ok(new AdminAuthResponse(token, expires, config.Username));
            }

            if (await db.PlatformAdmins.AnyAsync(ct)) return Fail();
            return Results.Problem("Admin access is not configured.", statusCode: 503);
        })
        .RequireRateLimiting(LoginRateLimit.PolicyName)
        .AllowAnonymous();

        var group = app.MapGroup("/api/admin")
            .RequireAuthorization(AuthClaims.AdminPolicy)
            .AddEndpointFilter(RequireLiveAdmin);

        group.MapGet("/me", (ClaimsPrincipal user, IOptions<AdminOptions> opts) =>
        {
            var (username, id) = CurrentAdmin(user, opts.Value);
            return Results.Ok(new { username, isConfigAdmin = id is null });
        });

        // ---- Change own password (DB admins only). Revokes existing tokens, so a fresh one is returned. ----
        group.MapPost("/me/password", async (
            ChangePasswordRequest req, ClaimsPrincipal user, IOptions<AdminOptions> opts,
            AppDbContext db, PasswordHasher hasher, TokenService tokens, CancellationToken ct) =>
        {
            var (_, id) = CurrentAdmin(user, opts.Value);
            if (id is null)
                return Results.Conflict(new { message = "Config admin password is managed in server settings." });

            var admin = await db.PlatformAdmins.FirstOrDefaultAsync(a => a.Id == id, ct);
            if (admin is null) return Results.Unauthorized();
            if (!hasher.Verify(req.CurrentPassword, admin.PasswordHash))
                return Results.BadRequest(new { message = "Current password is incorrect." });

            admin.PasswordHash = hasher.Hash(req.NewPassword);   // as sent: logins do not trim
            admin.PasswordChangedAt = DateTime.UtcNow;
            await db.SaveChangesAsync(ct);
            return Results.Ok(IssueToken(tokens, admin));
        })
        .ValidateBody<ChangePasswordRequest>();

        // ---- Admin accounts ----
        group.MapGet("/admins", async (
            ClaimsPrincipal user, IOptions<AdminOptions> opts, AppDbContext db, CancellationToken ct) =>
        {
            var (_, me) = CurrentAdmin(user, opts.Value);
            var admins = await db.PlatformAdmins.OrderBy(a => a.Username).ToListAsync(ct);
            return Results.Ok(admins.Select(a => ToDto(a, me)));
        });

        group.MapPost("/admins", async (
            CreateAdminRequest req, AppDbContext db, PasswordHasher hasher, CancellationToken ct) =>
        {
            var username = req.Username.Trim().ToLowerInvariant();
            if (await db.PlatformAdmins.AnyAsync(a => a.Username == username, ct))
                return Results.Conflict(new { message = "That username is already taken." });

            var password = string.IsNullOrWhiteSpace(req.Password) ? PasswordGenerator.Generate(14) : req.Password;   // as sent: logins do not trim
            var admin = new PlatformAdmin { Username = username, PasswordHash = hasher.Hash(password) };
            db.PlatformAdmins.Add(admin);
            await db.SaveChangesAsync(ct);

            return Results.Ok(new AdminCredentials(ToDto(admin, null), admin.Username, password));
        })
        .ValidateBody<CreateAdminRequest>();

        group.MapDelete("/admins/{id:guid}", async (
            Guid id, ClaimsPrincipal user, IOptions<AdminOptions> opts, AppDbContext db, CancellationToken ct) =>
        {
            var (_, me) = CurrentAdmin(user, opts.Value);
            if (me == id)
                return Results.Conflict(new { message = "You cannot delete your own admin account." });

            // Race safety: lock every admin row first, so two concurrent deletes cannot both see
            // "2 admins" and leave none. The second waits, then re-counts. (In-memory: no transactions.)
            await using var tx = db.Database.IsRelational() ? await db.Database.BeginTransactionAsync(ct) : null;
            if (tx is not null)
                await db.Database.ExecuteSqlRawAsync(@"SELECT 1 FROM ""PlatformAdmins"" FOR UPDATE", ct);

            var admin = await db.PlatformAdmins.FirstOrDefaultAsync(a => a.Id == id, ct);
            if (admin is null) return Results.NotFound();
            if (await db.PlatformAdmins.CountAsync(ct) <= 1)
                return Results.Conflict(new { message = "Cannot delete the last admin." });

            db.PlatformAdmins.Remove(admin);
            await db.SaveChangesAsync(ct);
            if (tx is not null) await tx.CommitAsync(ct);
            return Results.NoContent();
        });

        // ---- Platform-wide stats ----
        group.MapGet("/stats", async (AppDbContext db, CancellationToken ct) =>
        {
            var since = DateTime.UtcNow.AddDays(-30);

            // Per-tenant groups summed in memory: rows = number of companies, and it avoids a
            // constant-key GROUP BY.
            var tenants = await db.Tenants.Select(t => new { t.IsSuspended, t.CreatedAt }).ToListAsync(ct);
            var customers = await db.Customers.IgnoreQueryFilters().CountAsync(ct);
            var sales = await db.Sales.IgnoreQueryFilters()
                .GroupBy(x => x.TenantId)
                .Select(g => new
                {
                    Count = g.Count(),
                    Total = g.Sum(x => x.Amount),
                    Outstanding = g.Sum(x => x.Amount - x.AmountPaid),
                    Count30 = g.Count(x => x.Date >= since),
                    Total30 = g.Sum(x => x.Date >= since ? x.Amount : 0m),
                })
                .ToListAsync(ct);

            var suspended = tenants.Count(t => t.IsSuspended);
            return Results.Ok(new AdminStatsDto(
                tenants.Count, tenants.Count - suspended, suspended, customers,
                sales.Sum(x => x.Count), sales.Sum(x => x.Total), sales.Sum(x => x.Outstanding),
                sales.Sum(x => x.Count30), sales.Sum(x => x.Total30), tenants.Count(t => t.CreatedAt >= since)));
        });

        // ---- Audit feed (audit_logs is DB-only, not in the EF model) ----
        group.MapGet("/activity", async (
            Guid? tenantId, int? page, int? pageSize, AppDbContext db, CancellationToken ct) =>
        {
            var p = Math.Clamp(page ?? 1, 1, 100_000);   // bounds (p - 1) * size well inside int
            var size = Math.Clamp(pageSize ?? 50, 1, 100);

            // In-memory provider (tests / demo) has no audit table.
            if (!db.Database.IsRelational())
                return Results.Ok(new PagedResult<AuditLogEntryDto>([], 0, p, size));

            var (items, total) = await ReadAuditLogAsync(db, tenantId, p, size, ct);
            return Results.Ok(new PagedResult<AuditLogEntryDto>(items, total, p, size));
        });

        group.MapAdminCompanyEndpoints();
    }

    /// <summary>
    /// Returns the caller's admin username and (for DB-backed admins) id. Tokens issued before
    /// the adminUsername claim existed are config-admin tokens.
    /// </summary>
    internal static (string Username, Guid? Id) CurrentAdmin(ClaimsPrincipal user, AdminOptions config)
    {
        var username = user.FindFirstValue(AuthClaims.AdminUsername) ?? config.Username;
        return Guid.TryParse(user.FindFirstValue(AuthClaims.AdminId), out var id) ? (username, id) : (username, null);
    }

    /// <summary>
    /// Admin tokens live for days, so check the account on every admin request: a deleted DB admin,
    /// a token issued before the admin's last password change, or the config admin once its
    /// password is unset, gets 401.
    /// </summary>
    private static async ValueTask<object?> RequireLiveAdmin(EndpointFilterInvocationContext ctx, EndpointFilterDelegate next)
    {
        var http = ctx.HttpContext;
        var config = http.RequestServices.GetRequiredService<IOptions<AdminOptions>>().Value;
        var (_, id) = CurrentAdmin(http.User, config);

        bool live;
        if (id is null)
            live = !string.IsNullOrWhiteSpace(config.Password);
        else
        {
            var changedAt = await http.RequestServices.GetRequiredService<AppDbContext>().PlatformAdmins
                .Where(a => a.Id == id).Select(a => (DateTime?)a.PasswordChangedAt)
                .FirstOrDefaultAsync(http.RequestAborted);
            live = changedAt is not null && !TokenStamp.IsStale(http.User, TokenStamp.Of(changedAt.Value));
        }

        return live ? await next(ctx) : Results.Unauthorized();
    }

    private static AdminAuthResponse IssueToken(TokenService tokens, PlatformAdmin admin)
    {
        var (token, expires) = tokens.CreateAdmin(admin.Username, admin.Id, admin.PasswordChangedAt);
        return new AdminAuthResponse(token, expires, admin.Username);
    }

    private static PlatformAdminDto ToDto(PlatformAdmin a, Guid? me) =>
        new(a.Id, a.Username, a.CreatedAt, a.LastLoginAt, a.Id == me);

    private static async Task<(List<AuditLogEntryDto> Items, int Total)> ReadAuditLogAsync(
        AppDbContext db, Guid? tenantId, int page, int size, CancellationToken ct)
    {
        // Only short, non-sensitive fields are pulled out of the JSON row images (never hashes).
        // The tenant filter also matches the company's own Tenants row (which has no TenantId).
        var where = tenantId is null ? ""
            : "WHERE (tenant_id = @tenant OR (table_name = 'Tenants' AND record_id = @tenantText))";
        var sql = $"""
            SELECT id, changed_at, table_name, operation, record_id, tenant_id, changed_cols,
                   coalesce(new_data, old_data) ->> 'InvoiceNumber' AS invoice,
                   coalesce(new_data, old_data) ->> 'Amount'        AS amount,
                   coalesce(new_data, old_data) ->> 'Name'          AS name,
                   coalesce(new_data, old_data) ->> 'Username'      AS username,
                   coalesce(new_data, old_data) ->> 'Summary'       AS summary
            FROM audit_logs
            {where}
            ORDER BY changed_at DESC, id DESC
            LIMIT @limit OFFSET @offset;
            SELECT count(*) FROM audit_logs {where};
            """;

        // Opened through EF so the connection interceptor (app.actor) runs as for any other query.
        await db.Database.OpenConnectionAsync(ct);
        try
        {
            await using var cmd = db.Database.GetDbConnection().CreateCommand();
            cmd.CommandText = sql;
            if (tenantId is not null)
            {
                AddParam(cmd, "tenant", tenantId.Value);
                AddParam(cmd, "tenantText", tenantId.Value.ToString());
            }
            AddParam(cmd, "limit", size);
            AddParam(cmd, "offset", (page - 1) * size);

            var items = new List<AuditLogEntryDto>();
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                string? Str(int i) => reader.IsDBNull(i) ? null : reader.GetString(i);
                items.Add(new AuditLogEntryDto(
                    reader.GetInt64(0),
                    reader.GetDateTime(1),
                    reader.GetString(2),
                    reader.GetString(3),
                    Str(4),
                    reader.IsDBNull(5) ? null : reader.GetGuid(5),
                    reader.IsDBNull(6) ? null : reader.GetFieldValue<string[]>(6),
                    Summarize(Str(11), Str(7), Str(8), Str(9), Str(10))));
            }

            await reader.NextResultAsync(ct);
            await reader.ReadAsync(ct);
            var total = (int)reader.GetInt64(0);
            return (items, total);
        }
        finally
        {
            await db.Database.CloseConnectionAsync();
        }
    }

    private static void AddParam(DbCommand cmd, string name, object value)
    {
        var p = cmd.CreateParameter();
        p.ParameterName = name;
        p.Value = value;
        cmd.Parameters.Add(p);
    }

    private static string? Summarize(string? summary, string? invoice, string? amount, string? name, string? username)
    {
        var text = summary is not null ? summary
            : invoice is not null ? (amount is null ? invoice : $"{invoice} · {amount}") : name ?? username;
        return text is { Length: > 120 } ? text[..120] : text;
    }
}
