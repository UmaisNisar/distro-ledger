using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using DistroLedger.Api;
using DistroLedger.Domain;
using Xunit;

namespace DistroLedger.Tests;

public class ApiIntegrationTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _factory;
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
    };

    public ApiIntegrationTests(ApiFactory factory) => _factory = factory;

    // ---- helpers ----
    private static object OnboardBody(string slug, string taxIdLabel = "NTN #") => new
    {
        name = slug + " co",
        slug,
        password = "secret123",
        themeColor = "#0A84FF",
        currencyCode = "PKR",
        currencySymbol = "Rs",
        taxIdLabel,
        invoicePrefix = "INV",
        address = (string?)null,
        phone = (string?)null,
        city = (string?)null,
    };

    private async Task<HttpClient> OnboardClientAsync(string slug, string taxIdLabel = "NTN #")
    {
        var client = _factory.CreateClient();
        var res = await client.PostAsJsonAsync("/api/onboarding", OnboardBody(slug, taxIdLabel));
        res.EnsureSuccessStatusCode();
        var auth = await res.Content.ReadFromJsonAsync<AuthResponse>(Json);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth!.Token);
        return client;
    }

    private static async Task<Guid> CreateCustomerAsync(HttpClient client, string name)
    {
        var res = await client.PostAsJsonAsync("/api/customers", new { name });
        res.EnsureSuccessStatusCode();
        var c = await res.Content.ReadFromJsonAsync<CustomerDto>(Json);
        return c!.Id;
    }

    // ---- tests ----
    [Fact]
    public async Task Onboarding_returns_token_and_authorizes_requests()
    {
        var client = await OnboardClientAsync("acme");
        var settings = await client.GetAsync("/api/settings");
        Assert.Equal(HttpStatusCode.OK, settings.StatusCode);
        var company = await settings.Content.ReadFromJsonAsync<TenantDto>(Json);
        Assert.Equal("acme", company!.Slug);
    }

    [Fact]
    public async Task Protected_endpoint_without_token_is_401()
    {
        var client = _factory.CreateClient();
        var res = await client.GetAsync("/api/sales?page=1&pageSize=10");
        Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
    }

    [Fact]
    public async Task Duplicate_slug_is_conflict()
    {
        var client = _factory.CreateClient();
        (await client.PostAsJsonAsync("/api/onboarding", OnboardBody("dupe"))).EnsureSuccessStatusCode();
        var second = await client.PostAsJsonAsync("/api/onboarding", OnboardBody("dupe"));
        Assert.Equal(HttpStatusCode.Conflict, second.StatusCode);
    }

    [Fact]
    public async Task Login_succeeds_with_correct_password_and_fails_otherwise()
    {
        var client = _factory.CreateClient();
        (await client.PostAsJsonAsync("/api/onboarding", OnboardBody("loginco"))).EnsureSuccessStatusCode();

        var ok = await client.PostAsJsonAsync("/api/auth/login", new { slug = "loginco", password = "secret123" });
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);

        var bad = await client.PostAsJsonAsync("/api/auth/login", new { slug = "loginco", password = "wrong" });
        Assert.Equal(HttpStatusCode.Unauthorized, bad.StatusCode);
    }

    [Fact]
    public async Task Invalid_onboarding_slug_is_400()
    {
        var client = _factory.CreateClient();
        var body = new
        {
            name = "Bad", slug = "Bad Slug!", password = "secret123", themeColor = "#0A84FF",
            currencyCode = "PKR", currencySymbol = "Rs", taxIdLabel = "NTN #", invoicePrefix = "INV",
            address = (string?)null, phone = (string?)null, city = (string?)null,
        };
        var res = await client.PostAsJsonAsync("/api/onboarding", body);
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public async Task Full_sales_flow_rolls_up_into_dashboard_and_receivables()
    {
        var client = await OnboardClientAsync("flowco");
        var customerId = await CreateCustomerAsync(client, "Zee Mart");

        var saleRes = await client.PostAsJsonAsync("/api/sales", new
        {
            date = "2026-02-01",
            customerId,
            amount = 1000m,
            amountPaid = 300m,
            paymentStatus = "Unpaid", // ignored; derived server-side
            paymentMethod = "Cash",
            notes = (string?)null,
        });
        saleRes.EnsureSuccessStatusCode();
        var sale = await saleRes.Content.ReadFromJsonAsync<SaleDto>(Json);
        Assert.Equal("INV-2026-0001", sale!.InvoiceNumber);
        Assert.Equal("Partial", sale.PaymentStatus.ToString()); // 300 of 1000
        Assert.Equal(700m, sale.Outstanding);

        var overview = await client.GetFromJsonAsync<OverviewDto>("/api/dashboard/overview", Json);
        Assert.Equal(1000m, overview!.YearSales);
        Assert.Equal(700m, overview.TotalOutstanding);
        Assert.Equal(1, overview.CustomerCount);

        var receivables = await client.GetFromJsonAsync<ReceivablesDto>("/api/receivables", Json);
        Assert.Equal(700m, receivables!.TotalOutstanding);
        Assert.Single(receivables.Customers);
    }

    [Fact]
    public async Task Sale_with_paid_over_amount_is_rejected()
    {
        var client = await OnboardClientAsync("valco");
        var customerId = await CreateCustomerAsync(client, "Some Mart");
        var res = await client.PostAsJsonAsync("/api/sales", new
        {
            date = "2026-02-01", customerId, amount = 100m, amountPaid = 200m,
            paymentStatus = "Unpaid", paymentMethod = (string?)null, notes = (string?)null,
        });
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public async Task Tenants_cannot_see_each_others_data()
    {
        var a = await OnboardClientAsync("tenant-a");
        var b = await OnboardClientAsync("tenant-b");

        var aCustomerId = await CreateCustomerAsync(a, "A Mart");

        // B lists customers -> none
        var bList = await b.GetFromJsonAsync<CustomerDto[]>("/api/customers", Json);
        Assert.Empty(bList!);

        // B cannot fetch A's customer by id
        var bGet = await b.GetAsync($"/api/customers/{aCustomerId}");
        Assert.Equal(HttpStatusCode.NotFound, bGet.StatusCode);

        // A still sees its own
        var aList = await a.GetFromJsonAsync<CustomerDto[]>("/api/customers", Json);
        Assert.Single(aList!);
    }

    [Fact]
    public async Task Csv_import_creates_customers_and_unique_gapless_invoice_numbers()
    {
        var client = await OnboardClientAsync("importco");

        var csv = string.Join("\n", new[]
        {
            "Date,Invoice #,Customer Name,NTN #,Amount (PKR),Payment Status,Payment Method,Notes",
            "01-Feb-2026,,ZEE MART,0018406,18640,Paid,Cash,",
            "02-Feb-2026,,JUTT MILK SHOP,C 105079-4,23540,,,",
            "03-Feb-2026,,ZEE MART,0018406,1550,Unpaid,,repeat customer",
        });

        using var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(Encoding.UTF8.GetBytes(csv));
        file.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
        form.Add(file, "file", "feb.csv");

        var res = await client.PostAsync("/api/import/sales", form);
        res.EnsureSuccessStatusCode();
        var result = await res.Content.ReadFromJsonAsync<ImportResult>(Json);
        Assert.Equal(3, result!.Imported);

        // Two unique customers (ZEE MART deduped)
        var customers = await client.GetFromJsonAsync<CustomerDto[]>("/api/customers", Json);
        Assert.Equal(2, customers!.Length);

        // Three sales with gapless, unique invoice numbers
        var sales = await client.GetFromJsonAsync<PagedResult<SaleDto>>("/api/sales?page=1&pageSize=50", Json);
        Assert.Equal(3, sales!.Total);
        var numbers = sales.Items.Select(s => s.InvoiceNumber).OrderBy(x => x).ToArray();
        Assert.Equal(new[] { "INV-2026-0001", "INV-2026-0002", "INV-2026-0003" }, numbers);

        // Dashboard total = 18640 + 23540 + 1550
        var overview = await client.GetFromJsonAsync<OverviewDto>("/api/dashboard/overview", Json);
        Assert.Equal(43730m, overview!.YearSales);
    }

    [Fact]
    public async Task Customer_export_imports_into_another_company_without_sales_and_skips_existing()
    {
        var source = await OnboardClientAsync("custsrc");
        var salesCsv = string.Join("\n", new[]
        {
            "Date,Customer Name,NTN #,Amount,Payment Status",
            "01-Feb-2026,ZEE MART,0018406,18640,Paid",
            "02-Feb-2026,\"JUTT, MILK SHOP\",C 105079-4,23540,",
        });
        using (var salesForm = CsvForm(salesCsv))
            (await source.PostAsync("/api/import/sales", salesForm)).EnsureSuccessStatusCode();

        var exported = await source.GetStringAsync("/api/export/customers.csv");

        var target = await OnboardClientAsync("custdst");
        async Task<ImportResult> ImportCustomers()
        {
            using var form = CsvForm(exported);
            var res = await target.PostAsync("/api/import/customers", form);
            res.EnsureSuccessStatusCode();
            return (await res.Content.ReadFromJsonAsync<ImportResult>(Json))!;
        }

        var first = await ImportCustomers();
        Assert.Equal(2, first.Imported);

        var customers = await target.GetFromJsonAsync<CustomerDto[]>("/api/customers", Json);
        Assert.Equal(new[] { "JUTT, MILK SHOP", "ZEE MART" }, customers!.Select(c => c.Name).OrderBy(n => n).ToArray());
        Assert.Equal("0018406", customers!.Single(c => c.Name == "ZEE MART").TaxId);

        var sales = await target.GetFromJsonAsync<PagedResult<SaleDto>>("/api/sales?page=1&pageSize=50", Json);
        Assert.Equal(0, sales!.Total);

        // Re-importing the same file creates nothing new.
        var second = await ImportCustomers();
        Assert.Equal(0, second.Imported);
        Assert.Equal(2, second.Skipped);
    }

    [Fact]
    public async Task Concurrent_sale_creates_all_succeed_with_unique_gapless_numbers()
    {
        var client = await OnboardClientAsync("concurrentco");
        var customerId = await CreateCustomerAsync(client, "Rush Hour Mart");

        // Before the fix, parallel creates read the same counter value and collided (500).
        var responses = await Task.WhenAll(Enumerable.Range(0, 20).Select(_ =>
            client.PostAsJsonAsync("/api/sales", new
            {
                date = "2026-03-01", customerId, amount = 100m, amountPaid = 0m, paymentStatus = "Unpaid",
            })));

        Assert.All(responses, r => Assert.Equal(HttpStatusCode.Created, r.StatusCode));
        var numbers = (await Task.WhenAll(responses.Select(r => r.Content.ReadFromJsonAsync<SaleDto>(Json))))
            .Select(s => s!.InvoiceNumber).OrderBy(n => n).ToArray();
        Assert.Equal(Enumerable.Range(1, 20).Select(i => $"INV-2026-{i:0000}"), numbers);
    }

    [Fact]
    public async Task Sales_import_accepts_the_tenants_own_tax_id_label_as_a_header()
    {
        var client = await OnboardClientAsync("gstco", taxIdLabel: "GST No");
        var csv = "Date,Customer Name,GST No,Amount\n01-Feb-2026,LABEL MART,GST-778,1000";

        var result = await ImportSalesAsync(client, csv);

        Assert.Equal(1, result.Imported);
        var customers = await client.GetFromJsonAsync<CustomerDto[]>("/api/customers", Json);
        Assert.Equal("GST-778", Assert.Single(customers!).TaxId);
    }

    [Fact]
    public async Task Sales_import_rejects_bad_dates_and_partial_rows_without_a_paid_amount()
    {
        var client = await OnboardClientAsync("datesco");
        var csv = string.Join("\n", new[]
        {
            "Date,Customer Name,Amount,Payment Status",
            "31/31/2026,BAD DATE MART,1000,Paid",     // row 2: unreadable date -> error, skipped
            ",NO DATE MART,2000,Unpaid",              // row 3: blank date -> today + warning
            "05-Feb-2026,PARTIAL MART,3000,Partial",  // row 4: partial with no paid column -> error
            "06-Feb-2026,PAID MART,4000,Paid",        // row 5: fine
        });

        var result = await ImportSalesAsync(client, csv);

        Assert.Equal(2, result.Imported);
        Assert.Equal(2, result.Skipped);
        Assert.Contains(result.Errors, e => e.StartsWith("Row 2:") && e.Contains("31/31/2026"));
        Assert.Contains(result.Errors, e => e.StartsWith("Row 4:") && e.Contains("Partial"));
        Assert.Contains(result.Warnings, w => w.StartsWith("Row 3:") && w.Contains("today"));

        var sales = (await client.GetFromJsonAsync<PagedResult<SaleDto>>("/api/sales?page=1&pageSize=50", Json))!.Items;
        Assert.Equal(new[] { "NO DATE MART", "PAID MART" }, sales.Select(s => s.CustomerName).OrderBy(n => n).ToArray());
        Assert.Equal(DateTime.UtcNow.Date, sales.Single(s => s.CustomerName == "NO DATE MART").Date.Date);
        Assert.Equal(4000m, sales.Single(s => s.CustomerName == "PAID MART").AmountPaid);
    }

    [Fact]
    public async Task Sales_import_uses_an_amount_paid_column_and_rejects_a_contradicting_status()
    {
        var client = await OnboardClientAsync("paidcolco");
        var csv = string.Join("\n", new[]
        {
            "Date,Customer Name,Amount,Amount Paid,Payment Status",
            "01-Feb-2026,HALF MART,1000,400,Partial",   // row 2: partial with its paid amount
            "02-Feb-2026,NO STATUS MART,1000,1000,",    // row 3: status derived -> Paid
            "03-Feb-2026,LIAR MART,1000,100,Paid",      // row 4: contradiction -> error
            "04-Feb-2026,OVER MART,1000,1500,",         // row 5: paid > amount -> error
        });

        var result = await ImportSalesAsync(client, csv);

        Assert.Equal(2, result.Imported);
        Assert.Contains(result.Errors, e => e.StartsWith("Row 4:"));
        Assert.Contains(result.Errors, e => e.StartsWith("Row 5:"));
        var sales = (await client.GetFromJsonAsync<PagedResult<SaleDto>>("/api/sales?page=1&pageSize=50", Json))!.Items;
        var half = sales.Single(s => s.CustomerName == "HALF MART");
        Assert.Equal((400m, PaymentStatus.Partial), (half.AmountPaid, half.PaymentStatus));
        Assert.Equal(PaymentStatus.Paid, sales.Single(s => s.CustomerName == "NO STATUS MART").PaymentStatus);
    }

    [Fact]
    public async Task Csv_exports_neutralise_formulas_format_money_sort_stably_and_start_with_a_bom()
    {
        var client = await OnboardClientAsync("exportco");
        var evil = await CreateCustomerAsync(client, "=HYPERLINK(\"http://x\",\"y\")");
        var plain = await CreateCustomerAsync(client, "Plain Traders");
        async Task AddSale(Guid customerId, string date, decimal amount) =>
            (await client.PostAsJsonAsync("/api/sales", new
            {
                date, customerId, amount, amountPaid = 0m, paymentStatus = "Unpaid", notes = "+1 call back",
            })).EnsureSuccessStatusCode();
        await AddSale(plain, "2026-03-05", 200m);    // INV-2026-0001, later date
        await AddSale(evil, "2026-03-01", 0.5m);     // INV-2026-0002
        await AddSale(plain, "2026-03-01", 75m);     // INV-2026-0003, same date as 0002

        var bytes = await client.GetByteArrayAsync("/api/export/sales.csv");
        Assert.Equal(Encoding.UTF8.GetPreamble(), bytes[..3]);
        var lines = Encoding.UTF8.GetString(bytes[3..]).Split('\n', StringSplitOptions.RemoveEmptyEntries)
            .Select(l => l.TrimEnd('\r')).ToArray();
        Assert.Equal(new[] { "INV-2026-0002", "INV-2026-0003", "INV-2026-0001" },
            lines.Skip(1).Select(l => l.Split(',')[1]).ToArray());
        Assert.Contains("\"'=HYPERLINK(\"\"http://x\"\",\"\"y\"\")\"", lines[1]);
        Assert.Contains(",0.50,0.00,0.50,", lines[1]);
        Assert.Contains(",200.00,0.00,200.00,", lines[3]);
        Assert.EndsWith(",'+1 call back", lines[3]);

        // The guarded customers export still re-imports to the original names.
        var customersCsv = await client.GetByteArrayAsync("/api/export/customers.csv");
        Assert.Equal(Encoding.UTF8.GetPreamble(), customersCsv[..3]);
        var target = await OnboardClientAsync("exportdst");
        using (var form = CsvForm(Encoding.UTF8.GetString(customersCsv)))
            (await target.PostAsync("/api/import/customers", form)).EnsureSuccessStatusCode();
        var names = (await target.GetFromJsonAsync<CustomerDto[]>("/api/customers", Json))!.Select(c => c.Name);
        Assert.Contains("=HYPERLINK(\"http://x\",\"y\")", names);
    }

    private async Task<ImportResult> ImportSalesAsync(HttpClient client, string csv)
    {
        using var form = CsvForm(csv);
        var res = await client.PostAsync("/api/import/sales", form);
        res.EnsureSuccessStatusCode();
        return (await res.Content.ReadFromJsonAsync<ImportResult>(Json))!;
    }

    private static MultipartFormDataContent CsvForm(string csv)
    {
        var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(Encoding.UTF8.GetBytes(csv));
        file.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
        form.Add(file, "file", "data.csv");
        return form;
    }
}
