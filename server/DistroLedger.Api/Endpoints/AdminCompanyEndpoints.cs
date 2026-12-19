using System.Security.Claims;
using DistroLedger.Api.Auth;
using DistroLedger.Domain;
using DistroLedger.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace DistroLedger.Api.Endpoints;

/// <summary>
/// Cross-tenant company management for platform admins. Mapped onto the admin group, so every
/// route here already requires the admin policy. Customer / sale queries use IgnoreQueryFilters.
/// </summary>
public static class AdminCompanyEndpoints
{
    private record SaleAgg(int Count, decimal Total, decimal Outstanding, DateTime? LastSaleAt);

    private static readonly SaleAgg NoSales = new(0, 0m, 0m, null);

    public static void MapAdminCompanyEndpoints(this RouteGroupBuilder group)
    {
        // ---- List all companies with aggregates (3 queries, no N+1) ----
        group.MapGet("/companies", async (AppDbContext db, CancellationToken ct) =>
        {
            var tenants = await db.Tenants.OrderBy(t => t.Name).ToListAsync(ct);

            var customers = await db.Customers.IgnoreQueryFilters()
                .GroupBy(c => c.TenantId)
                .Select(g => new { g.Key, Count = g.Count() })
                .ToDictionaryAsync(x => x.Key, x => x.Count, ct);

            var sales = await AggregateByTenant(db.Sales.IgnoreQueryFilters(), ct);

            return Results.Ok(tenants.Select(t =>
                ToListDto(t, customers.GetValueOrDefault(t.Id), sales.GetValueOrDefault(t.Id) ?? NoSales)));
        });

        group.MapGet("/companies/{id:guid}", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var tenant = await db.Tenants.FirstOrDefaultAsync(t => t.Id == id, ct);
            return tenant is null ? Results.NotFound() : Results.Ok(await LoadDetailAsync(db, tenant, ct));
        });

        // ---- Create a company (admin-provisioned) ----
        group.MapPost("/companies", async (
            CreateCompanyRequest req, AppDbContext db, PasswordHasher hasher, CancellationToken ct) =>
        {
            var slug = (req.Slug ?? "").Trim().ToLowerInvariant();
            if (string.IsNullOrWhiteSpace(req.Name) || string.IsNullOrWhiteSpace(slug))
                return Results.BadRequest(new { message = "Name and handle are required." });
            if (!System.Text.RegularExpressions.Regex.IsMatch(slug, "^[a-z0-9-]+$"))
                return Results.BadRequest(new { message = "Handle may contain only lowercase letters, numbers and hyphens." });
            if (await db.Tenants.AnyAsync(t => t.Slug == slug, ct))
                return Results.Conflict(new { message = "That company handle is already taken." });

            var password = string.IsNullOrWhiteSpace(req.Password) ? PasswordGenerator.Generate() : req.Password!.Trim();

            var tenant = new Tenant
            {
                Name = req.Name.Trim(),
                Slug = slug,
                PasswordHash = hasher.Hash(password),
                ThemeColor = Blank(req.ThemeColor, "#0A84FF"),
                CurrencyCode = Blank(req.CurrencyCode, "PKR"),
                CurrencySymbol = Blank(req.CurrencySymbol, "Rs"),
                TaxIdLabel = Blank(req.TaxIdLabel, "NTN #"),
                InvoicePrefix = Blank(req.InvoicePrefix, "INV"),
                Address = req.Address,
                Phone = req.Phone,
                City = req.City,
            };
            db.Tenants.Add(tenant);
            await db.SaveChangesAsync(ct);

            return Results.Ok(new CompanyCredentials(ToListDto(tenant, 0, NoSales), tenant.Slug, password));
        });

        // ---- Edit settings (incl. handle) ----
        group.MapPut("/companies/{id:guid}", async (
            Guid id, AdminUpdateCompanyRequest req, AppDbContext db, CancellationToken ct) =>
        {
            var tenant = await db.Tenants.FirstOrDefaultAsync(t => t.Id == id, ct);
            if (tenant is null) return Results.NotFound();

            var slug = req.Slug.Trim();
            if (slug != tenant.Slug && await db.Tenants.AnyAsync(t => t.Slug == slug && t.Id != id, ct))
                return Results.Conflict(new { message = "That company handle is already taken." });

            tenant.Name = req.Name.Trim();
            tenant.Slug = slug;
            tenant.ThemeColor = req.ThemeColor;
            tenant.CurrencyCode = req.CurrencyCode;
            tenant.CurrencySymbol = req.CurrencySymbol;
            tenant.TaxIdLabel = req.TaxIdLabel;
            tenant.InvoicePrefix = req.InvoicePrefix;
            tenant.Address = req.Address;
            tenant.Phone = req.Phone;
            tenant.City = req.City;
            await db.SaveChangesAsync(ct);

            return Results.Ok(await LoadDetailAsync(db, tenant, ct));
        })
        .ValidateBody<AdminUpdateCompanyRequest>();

        // ---- Reset a company's password (given, or generated) ----
        group.MapPost("/companies/{id:guid}/reset-password", async (
            Guid id, ResetPasswordRequest? req, AppDbContext db, PasswordHasher hasher, TenantAuthCache cache,
            CancellationToken ct) =>
        {
            var tenant = await db.Tenants.FirstOrDefaultAsync(t => t.Id == id, ct);
            if (tenant is null) return Results.NotFound();

            var password = string.IsNullOrWhiteSpace(req?.Password) ? PasswordGenerator.Generate() : req.Password.Trim();
            tenant.PasswordHash = hasher.Hash(password);
            tenant.PasswordChangedAt = DateTime.UtcNow;   // revokes the company's existing tokens
            await db.SaveChangesAsync(ct);
            cache.Invalidate(id);

            return Results.Ok(new CompanyCredentials(ToListDto(tenant, 0, NoSales), tenant.Slug, password));
        })
        .ValidateBody<ResetPasswordRequest>();

        group.MapPost("/companies/{id:guid}/suspend", (Guid id, AppDbContext db, TenantAuthCache cache, CancellationToken ct) =>
            SetSuspendedAsync(id, true, db, cache, ct));
        group.MapPost("/companies/{id:guid}/unsuspend", (Guid id, AppDbContext db, TenantAuthCache cache, CancellationToken ct) =>
            SetSuspendedAsync(id, false, db, cache, ct));

        // ---- Impersonate: a short-lived tenant token, same shape as company login ----
        group.MapPost("/companies/{id:guid}/impersonate", async (
            Guid id, ClaimsPrincipal user, IOptions<AdminOptions> opts, AppDbContext db, TokenService tokens,
            CancellationToken ct) =>
        {
            var tenant = await db.Tenants.FirstOrDefaultAsync(t => t.Id == id, ct);
            if (tenant is null) return Results.NotFound();
            if (tenant.IsSuspended) return Results.Conflict(new { message = "Company is suspended." });

            var (adminUsername, _) = AdminEndpoints.CurrentAdmin(user, opts.Value);

            // Explicit activity marker (no row changes on impersonation, so no trigger fires).
            // audit_logs has no CHECK constraints; 'IMPERSONATE' reads clearly in /activity.
            if (db.Database.IsRelational())
            {
                var summary = $"{adminUsername} impersonated {tenant.Name} ({tenant.Slug})";
                await db.Database.ExecuteSqlInterpolatedAsync($@"
                    INSERT INTO audit_logs (table_name, operation, record_id, tenant_id, new_data, changed_by)
                    VALUES ('Impersonation', 'IMPERSONATE', {tenant.Id.ToString()}, {tenant.Id},
                            jsonb_build_object('Summary', {summary}::text), {"admin:" + adminUsername})", ct);
            }

            var (token, expires) = tokens.Create(tenant, TimeSpan.FromHours(1), adminUsername);
            return Results.Ok(new AuthResponse(token, expires, tenant.ToDto()));
        });

        // ---- Copy customers (never sales) from another company, skipping existing names ----
        group.MapPost("/companies/{id:guid}/copy-customers", async (
            Guid id, CopyCustomersRequest req, AppDbContext db, CancellationToken ct) =>
        {
            if (req.SourceCompanyId == id)
                return Results.BadRequest(new { message = "Source and target company must differ." });

            var ids = new[] { id, req.SourceCompanyId };
            if (await db.Tenants.CountAsync(t => ids.Contains(t.Id), ct) != 2) return Results.NotFound();

            var existing = (await db.Customers.IgnoreQueryFilters()
                    .Where(c => c.TenantId == id).Select(c => c.Name).ToListAsync(ct))
                .Select(n => n.Trim()).ToHashSet(StringComparer.OrdinalIgnoreCase);

            var source = await db.Customers.IgnoreQueryFilters().AsNoTracking()
                .Where(c => c.TenantId == req.SourceCompanyId).OrderBy(c => c.Name).ToListAsync(ct);

            var imported = 0;
            var now = DateTime.UtcNow;
            foreach (var c in source)
            {
                if (!existing.Add(c.Name.Trim())) continue;
                db.Customers.Add(new Customer
                {
                    TenantId = id,
                    Name = c.Name,
                    TaxId = c.TaxId,
                    OtherIds = c.OtherIds,
                    Phone = c.Phone,
                    Address = c.Address,
                    City = c.City,
                    CreatedAt = now,
                });
                imported++;
            }
            await db.SaveChangesAsync(ct);

            return Results.Ok(new CopyCustomersResult(imported, source.Count - imported));
        });

        // ---- Delete a company with all its data ----
        // Sales -> Customers is ON DELETE RESTRICT, which Postgres checks immediately, so relying on
        // the Tenant cascade can fail depending on the order the cascades fire. Instead the rows are
        // loaded and removed explicitly; EF orders the DELETEs (sales, customers, counters, tenant)
        // and SaveChanges runs them in one transaction.
        group.MapDelete("/companies/{id:guid}", async (
            Guid id, AppDbContext db, TenantAuthCache cache, CancellationToken ct) =>
        {
            var tenant = await db.Tenants.FirstOrDefaultAsync(t => t.Id == id, ct);
            if (tenant is null) return Results.NotFound();

            db.Sales.RemoveRange(await db.Sales.IgnoreQueryFilters().Where(s => s.TenantId == id).ToListAsync(ct));
            db.Customers.RemoveRange(await db.Customers.IgnoreQueryFilters().Where(c => c.TenantId == id).ToListAsync(ct));
            db.InvoiceCounters.RemoveRange(await db.InvoiceCounters.Where(c => c.TenantId == id).ToListAsync(ct));
            db.Tenants.Remove(tenant);
            await db.SaveChangesAsync(ct);
            cache.Invalidate(id);
            return Results.NoContent();
        });
    }

    private static async Task<IResult> SetSuspendedAsync(
        Guid id, bool suspended, AppDbContext db, TenantAuthCache cache, CancellationToken ct)
    {
        var tenant = await db.Tenants.FirstOrDefaultAsync(t => t.Id == id, ct);
        if (tenant is null) return Results.NotFound();
        tenant.IsSuspended = suspended;
        await db.SaveChangesAsync(ct);
        cache.Invalidate(id);
        return Results.NoContent();
    }

    private static CompanyAdminDto ToListDto(Tenant t, int customers, SaleAgg s) => new(
        t.Id, t.Name, t.Slug, t.CurrencyCode, t.CurrencySymbol, t.IsSuspended,
        customers, s.Count, s.Total, s.Outstanding, s.LastSaleAt, t.LastLoginAt, t.CreatedAt);

    private static async Task<Dictionary<Guid, SaleAgg>> AggregateByTenant(IQueryable<Sale> sales, CancellationToken ct)
    {
        var rows = await sales
            .GroupBy(s => s.TenantId)
            .Select(g => new
            {
                g.Key,
                Count = g.Count(),
                Total = g.Sum(s => s.Amount),
                Outstanding = g.Sum(s => s.Amount - s.AmountPaid),
                LastSaleAt = g.Max(s => (DateTime?)s.Date),
            })
            .ToListAsync(ct);
        return rows.ToDictionary(r => r.Key, r => new SaleAgg(r.Count, r.Total, r.Outstanding, r.LastSaleAt));
    }

    private static async Task<CompanyDetailDto> LoadDetailAsync(AppDbContext db, Tenant t, CancellationToken ct)
    {
        var sales = db.Sales.IgnoreQueryFilters().Where(s => s.TenantId == t.Id);

        var customers = await db.Customers.IgnoreQueryFilters().CountAsync(c => c.TenantId == t.Id, ct);

        var agg = (await AggregateByTenant(sales, ct)).GetValueOrDefault(t.Id) ?? NoSales;

        // Last 12 calendar months including the current one, oldest first, zero-filled.
        var now = DateTime.UtcNow;
        var from = new DateTime(now.Year, now.Month, 1, 0, 0, 0, DateTimeKind.Utc).AddMonths(-11);
        var byMonth = await sales
            .Where(s => s.Date >= from)
            .GroupBy(s => new { s.Date.Year, s.Date.Month })
            .Select(g => new { g.Key.Year, g.Key.Month, Total = g.Sum(s => s.Amount), Count = g.Count() })
            .ToListAsync(ct);
        var monthly = Enumerable.Range(0, 12).Select(i =>
        {
            var m = from.AddMonths(i);
            var hit = byMonth.FirstOrDefault(x => x.Year == m.Year && x.Month == m.Month);
            return new AdminMonthTotal(m.Year, m.Month, hit?.Total ?? 0m, hit?.Count ?? 0);
        }).ToList();

        var recent = await sales
            .OrderByDescending(s => s.Date).ThenByDescending(s => s.CreatedAt)
            .Take(10)
            .Select(s => new AdminRecentSale(s.InvoiceNumber, s.Date, s.Customer!.Name, s.Amount, s.PaymentStatus))
            .ToListAsync(ct);

        return new CompanyDetailDto(
            t.Id, t.Name, t.Slug, t.ThemeColor, t.CurrencyCode, t.CurrencySymbol, t.TaxIdLabel,
            t.InvoicePrefix, t.Address, t.Phone, t.City, t.IsSuspended, t.CreatedAt, t.LastLoginAt,
            customers, agg.Count, agg.Total, agg.Outstanding, agg.LastSaleAt, monthly, recent);
    }

    private static string Blank(string? value, string fallback) =>
        string.IsNullOrWhiteSpace(value) ? fallback : value.Trim();
}
