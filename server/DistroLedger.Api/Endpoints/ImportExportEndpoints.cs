using System.Globalization;
using System.Text;
using CsvHelper;
using CsvHelper.Configuration;
using DistroLedger.Api.Services;
using DistroLedger.Domain;
using DistroLedger.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace DistroLedger.Api.Endpoints;

public static class ImportExportEndpoints
{
    private static readonly string[] DateFormats =
        { "d-MMM-yyyy", "dd-MMM-yyyy", "d-MMM-yy", "yyyy-MM-dd", "d/M/yyyy", "M/d/yyyy", "dd/MM/yyyy" };

    public static void MapImportExportEndpoints(this IEndpointRouteBuilder app)
    {
        // ---- Import sales from a CSV shaped like the source monthly sheets ----
        app.MapPost("/api/import/sales", async (
            IFormFile file, AppDbContext db, InvoiceNumberService invoices, CancellationToken ct) =>
        {
            if (file is null || file.Length == 0)
                return Results.BadRequest(new { message = "No file uploaded." });

            var tenantId = db.CurrentTenantId;
            var tenant = await db.Tenants.FirstOrDefaultAsync(t => t.Id == tenantId, ct);
            if (tenant is null) return Results.Unauthorized();

            // Existing customers by normalized name for de-dupe. Names are not unique, so when two
            // customers share one, rows go to the oldest (ToDictionary would throw here).
            var customers = await db.Customers.OrderBy(c => c.CreatedAt).ToListAsync(ct);
            var byName = new Dictionary<string, Customer>();
            foreach (var c in customers) byName.TryAdd(Norm(c.Name), c);

            // The tenant's own tax-ID label (Settings, e.g. "GST No") is a valid header too.
            var taxIdHeaders = new[] { tenant.TaxIdLabel, "NTN #", "NTN", "Tax ID", "TaxId" }
                .Where(h => !string.IsNullOrWhiteSpace(h)).Select(h => h.Trim()).Distinct().ToArray();
            var today = DateTime.SpecifyKind(DateTime.UtcNow.Date, DateTimeKind.Utc);

            int skipped = 0;
            var errors = new List<string>();
            var warnings = new List<string>();
            var pending = new List<Sale>();

            using var reader = new StreamReader(file.OpenReadStream(), Encoding.UTF8);
            using var csv = new CsvReader(reader, new CsvConfiguration(CultureInfo.InvariantCulture)
            {
                HasHeaderRecord = true,
                MissingFieldFound = null,
                BadDataFound = null,
                TrimOptions = TrimOptions.Trim
            });

            await csv.ReadAsync();
            csv.ReadHeader();

            var row = 1;
            while (await csv.ReadAsync())
            {
                row++;
                var name = Field(csv, "Customer Name", "Customer", "Name");
                var amountRaw = Field(csv, "Amount (PKR)", "Amount", "Total");
                if (string.IsNullOrWhiteSpace(name) && string.IsNullOrWhiteSpace(amountRaw))
                {
                    skipped++;
                    continue; // blank row
                }

                if (string.IsNullOrWhiteSpace(name))
                {
                    errors.Add($"Row {row}: missing customer name.");
                    skipped++;
                    continue;
                }

                if (!TryParseAmount(amountRaw, out var amount) || amount <= 0)
                {
                    errors.Add($"Row {row}: invalid amount '{amountRaw}'.");
                    skipped++;
                    continue;
                }

                // A date that is present but unreadable is an error (never guess); a blank one
                // falls back to today and is reported as a warning.
                var dateRaw = Field(csv, "Date");
                DateTime date;
                if (dateRaw is null)
                {
                    date = today;
                    warnings.Add($"Row {row}: no date, imported with today's date ({today:yyyy-MM-dd}).");
                }
                else if (ParseDate(dateRaw) is { } parsed)
                {
                    date = DateTime.SpecifyKind(parsed, DateTimeKind.Utc);
                }
                else
                {
                    errors.Add($"Row {row}: unrecognised date '{dateRaw}'.");
                    skipped++;
                    continue;
                }

                // Amount paid: an "Amount Paid" column wins and sets the status (a status that
                // contradicts it is an error). Without one, Paid = full amount, Unpaid = 0, and
                // Partial cannot be imported because the received amount is unknown.
                var statusRaw = Field(csv, "Payment Status", "Status");
                var status = ParseStatus(statusRaw);
                var paidRaw = Field(csv, "Amount Paid", "Paid Amount", "Amount Received", "Received");
                decimal amountPaid;
                if (paidRaw is not null)
                {
                    if (!TryParseAmount(paidRaw, out amountPaid) || amountPaid < 0 || amountPaid > amount)
                    {
                        errors.Add($"Row {row}: amount paid '{paidRaw}' must be a number from 0 to the sale amount.");
                        skipped++;
                        continue;
                    }
                    var derived = SaleEndpoints.DeriveStatus(amount, amountPaid);
                    if (statusRaw is not null && derived != status)
                    {
                        errors.Add($"Row {row}: status '{statusRaw}' does not match amount paid '{paidRaw}'.");
                        skipped++;
                        continue;
                    }
                    status = derived;
                }
                else if (status == PaymentStatus.Partial)
                {
                    errors.Add($"Row {row}: a Partial sale needs the amount received in an \"Amount Paid\" column.");
                    skipped++;
                    continue;
                }
                else
                {
                    amountPaid = status == PaymentStatus.Paid ? amount : 0m;
                }

                var key = Norm(name);
                if (!byName.TryGetValue(key, out var customer))
                {
                    customer = new Customer
                    {
                        TenantId = tenantId,
                        Name = name.Trim(),
                        TaxId = Field(csv, taxIdHeaders)
                    };
                    db.Customers.Add(customer);
                    byName[key] = customer;
                }

                pending.Add(new Sale
                {
                    TenantId = tenantId,
                    Date = date,
                    Customer = customer,
                    Amount = amount,
                    AmountPaid = amountPaid,
                    PaymentStatus = status,
                    PaymentMethod = ParseMethod(Field(csv, "Payment Method", "Method")),
                    Notes = Field(csv, "Notes")
                });
            }

            // Numbers are reserved in file order and saved with the sales as one unit, so a failed
            // import leaves no gap and cannot collide with sales created at the same time.
            // Year order (stable, so file order within a year and the same numbers) locks the
            // per-year counters in one fixed order: two concurrent imports cannot deadlock.
            await invoices.InScopeAsync(async () =>
            {
                foreach (var sale in pending.OrderBy(s => s.Date.Year))
                {
                    sale.InvoiceNumber = await invoices.NextAsync(tenantId, tenant.InvoicePrefix, sale.Date.Year, ct);
                    db.Sales.Add(sale);
                }
                return await db.SaveChangesAsync(ct);
            }, ct);
            return Results.Ok(new ImportResult(pending.Count, skipped, errors, warnings));
        })
        .DisableAntiforgery()
        .RequireAuthorization();

        // ---- Import customers from a CSV (same columns as the customers export) ----
        // Customer master data only: no sales are created. Rows whose name already exists
        // (case-insensitive) are skipped, so re-running the same file is safe.
        app.MapPost("/api/import/customers", async (IFormFile file, AppDbContext db, CancellationToken ct) =>
        {
            if (file is null || file.Length == 0)
                return Results.BadRequest(new { message = "No file uploaded." });

            var tenantId = db.CurrentTenantId;
            var existing = (await db.Customers.Select(c => c.Name).ToListAsync(ct))
                .Select(Norm).ToHashSet();

            int imported = 0, skipped = 0;
            var errors = new List<string>();

            using var reader = new StreamReader(file.OpenReadStream(), Encoding.UTF8);
            using var csv = new CsvReader(reader, new CsvConfiguration(CultureInfo.InvariantCulture)
            {
                HasHeaderRecord = true,
                MissingFieldFound = null,
                BadDataFound = null,
                TrimOptions = TrimOptions.Trim
            });

            await csv.ReadAsync();
            csv.ReadHeader();

            var row = 1;
            while (await csv.ReadAsync())
            {
                row++;
                var name = Field(csv, "Customer Name", "Customer", "Name");
                if (string.IsNullOrWhiteSpace(name))
                {
                    skipped++;
                    continue; // blank row
                }

                if (name.Length > 300)
                {
                    errors.Add($"Row {row}: customer name is longer than 300 characters.");
                    skipped++;
                    continue;
                }

                if (!existing.Add(Norm(name)))
                {
                    skipped++; // already exists (or repeated in the file)
                    continue;
                }

                db.Customers.Add(new Customer
                {
                    TenantId = tenantId,
                    Name = name,
                    TaxId = Field(csv, "Tax ID", "TaxId", "NTN #", "NTN"),
                    OtherIds = Field(csv, "Other IDs", "OtherIds"),
                    Phone = Field(csv, "Phone"),
                    Address = Field(csv, "Address"),
                    City = Field(csv, "City")
                });
                imported++;
            }

            await db.SaveChangesAsync(ct);
            return Results.Ok(new ImportResult(imported, skipped, errors, []));
        })
        .DisableAntiforgery()
        .RequireAuthorization();

        // ---- Export sales as CSV ----
        app.MapGet("/api/export/sales.csv", async (AppDbContext db, int? year, CancellationToken ct) =>
        {
            var query = db.Sales.Include(s => s.Customer).AsQueryable();
            if (year is not null) query = query.Where(s => s.Date.Year == year);
            var sales = await query.OrderBy(s => s.Date).ThenBy(s => s.InvoiceNumber).ToListAsync(ct);

            var sb = new StringBuilder();
            sb.AppendLine("Date,Invoice #,Customer Name,Tax ID,Amount,Amount Paid,Outstanding,Payment Status,Payment Method,Notes");
            foreach (var s in sales)
            {
                sb.AppendLine(string.Join(",", new[]
                {
                    s.Date.ToString("yyyy-MM-dd"),
                    Csv(s.InvoiceNumber),
                    Csv(s.Customer?.Name),
                    Csv(s.Customer?.TaxId),
                    Money(s.Amount),
                    Money(s.AmountPaid),
                    Money(s.Amount - s.AmountPaid),
                    s.PaymentStatus.ToString(),
                    s.PaymentMethod?.ToString() ?? "",
                    Csv(s.Notes)
                }));
            }
            return CsvFile(sb, "sales.csv");
        }).RequireAuthorization();

        // ---- Export customers as CSV ----
        app.MapGet("/api/export/customers.csv", async (AppDbContext db, CancellationToken ct) =>
        {
            var rows = await db.Customers
                .OrderBy(c => c.Name).ThenBy(c => c.CreatedAt)
                .Select(c => new
                {
                    c.Name, c.TaxId, c.OtherIds, c.Phone, c.Address, c.City,
                    Total = c.Sales.Sum(s => (decimal?)s.Amount) ?? 0m
                })
                .ToListAsync(ct);

            var sb = new StringBuilder();
            sb.AppendLine("Customer Name,Tax ID,Other IDs,Phone,Address,City,Total Sales");
            foreach (var c in rows)
            {
                sb.AppendLine(string.Join(",", new[]
                {
                    Csv(c.Name), Csv(c.TaxId), Csv(c.OtherIds), Csv(c.Phone),
                    Csv(c.Address), Csv(c.City), Money(c.Total)
                }));
            }
            return CsvFile(sb, "customers.csv");
        }).RequireAuthorization();
    }

    // ---- helpers ----
    private static string? Field(CsvReader csv, params string[] names)
    {
        foreach (var n in names)
            if (csv.TryGetField<string>(n, out var v) && !string.IsNullOrWhiteSpace(v))
                return UnescapeFormula(v.Trim());
        return null;
    }

    // Cells starting with these are run as formulas by Excel/Sheets (CSV injection).
    private static readonly char[] FormulaStarts = { '=', '+', '-', '@', '\t', '\r' };

    /// <summary>Undoes the export's leading-apostrophe guard, so exported files re-import cleanly.</summary>
    private static string UnescapeFormula(string v) =>
        v.Length > 1 && v[0] == '\'' && FormulaStarts.Contains(v[1]) ? v[1..] : v;

    private static string Norm(string s) => s.Trim().ToLowerInvariant();

    private static bool TryParseAmount(string? raw, out decimal amount)
    {
        amount = 0;
        if (string.IsNullOrWhiteSpace(raw)) return false;
        var cleaned = raw.Replace(",", "").Replace(" ", "").Replace("Rs", "").Replace("$", "");
        return decimal.TryParse(cleaned, NumberStyles.Any, CultureInfo.InvariantCulture, out amount);
    }

    private static DateTime? ParseDate(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        if (DateTime.TryParseExact(raw, DateFormats, CultureInfo.InvariantCulture, DateTimeStyles.None, out var d))
            return d.Date;
        if (DateTime.TryParse(raw, CultureInfo.InvariantCulture, DateTimeStyles.None, out d))
            return d.Date;
        return null;
    }

    private static PaymentStatus ParseStatus(string? raw) => raw?.Trim().ToLowerInvariant() switch
    {
        "paid" => PaymentStatus.Paid,
        "partial" => PaymentStatus.Partial,
        _ => PaymentStatus.Unpaid
    };

    private static PaymentMethod? ParseMethod(string? raw) => raw?.Trim().ToLowerInvariant() switch
    {
        "cash" => PaymentMethod.Cash,
        "bank" => PaymentMethod.Bank,
        "cheque" or "check" => PaymentMethod.Cheque,
        "credit" => PaymentMethod.Credit,
        null or "" => null,
        _ => PaymentMethod.Other
    };

    private static string Money(decimal value) => value.ToString("0.00", CultureInfo.InvariantCulture);

    /// <summary>UTF-8 with a BOM, so Excel opens Urdu and accented names correctly.</summary>
    private static IResult CsvFile(StringBuilder sb, string name) =>
        Results.File(Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(sb.ToString())).ToArray(),
            "text/csv; charset=utf-8", name);

    private static string Csv(string? value)
    {
        if (string.IsNullOrEmpty(value)) return "";
        // A leading apostrophe makes spreadsheets treat the cell as text, not a formula.
        if (FormulaStarts.Contains(value[0])) value = "'" + value;
        if (value.Contains(',') || value.Contains('"') || value.Contains('\n') || value.Contains('\r'))
            return "\"" + value.Replace("\"", "\"\"") + "\"";
        return value;
    }
}
