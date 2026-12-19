using System.Data.Common;
using DistroLedger.Domain;
using DistroLedger.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace DistroLedger.Api.Services;

/// <summary>
/// Generates gapless, unique invoice numbers per tenant + year, e.g. "INV-2026-0001".
/// Callers reserve numbers and save the sales inside <see cref="InScopeAsync{T}"/>, so two
/// concurrent creates never get the same number and a failed save leaves no gap.
/// </summary>
public class InvoiceNumberService
{
    // Postgres: one atomic upsert. The updated counter row stays locked until the caller's
    // transaction ends, so a concurrent create waits, then increments the committed value
    // (or reuses the number if this transaction rolled back).
    private const string NextSql = """
        INSERT INTO "InvoiceCounters" ("TenantId", "Year", "LastNumber")
        VALUES (@tenantId, @year, 1)
        ON CONFLICT ("TenantId", "Year")
        DO UPDATE SET "LastNumber" = "InvoiceCounters"."LastNumber" + 1
        RETURNING "LastNumber"
        """;

    // The in-memory provider (tests, local demo) has no transactions or row locks:
    // serialise numbering scopes in-process instead.
    private static readonly SemaphoreSlim InMemoryGate = new(1, 1);

    private readonly AppDbContext _db;

    public InvoiceNumberService(AppDbContext db) => _db = db;

    /// <summary>
    /// Runs <paramref name="work"/> (which calls <see cref="NextAsync"/> and SaveChanges) as one
    /// unit: a transaction on Postgres, committed when the work returns; an in-process lock
    /// in memory. Only reserve numbers in here once the request is known to be valid.
    /// </summary>
    public async Task<T> InScopeAsync<T>(Func<Task<T>> work, CancellationToken ct)
    {
        if (_db.Database.IsRelational())
        {
            await using var tx = await _db.Database.BeginTransactionAsync(ct);
            var result = await work();
            await tx.CommitAsync(ct);
            return result;
        }

        await InMemoryGate.WaitAsync(ct);
        try { return await work(); }
        finally { InMemoryGate.Release(); }
    }

    /// <summary>
    /// Reserves the next number for the given tenant/year and returns the formatted string.
    /// Call inside <see cref="InScopeAsync{T}"/>; the caller saves the sale in the same scope.
    /// </summary>
    public async Task<string> NextAsync(Guid tenantId, string prefix, int year, CancellationToken ct)
    {
        var number = _db.Database.IsRelational()
            ? await NextRelationalAsync(tenantId, year, ct)
            : await NextInMemoryAsync(tenantId, year, ct);
        return $"{prefix}-{year}-{number:0000}";
    }

    private async Task<int> NextRelationalAsync(Guid tenantId, int year, CancellationToken ct)
    {
        var tx = _db.Database.CurrentTransaction
                 ?? throw new InvalidOperationException("Invoice numbers must be reserved inside InScopeAsync.");

        await using var cmd = _db.Database.GetDbConnection().CreateCommand();
        cmd.Transaction = tx.GetDbTransaction();
        cmd.CommandText = NextSql;
        AddParameter(cmd, "tenantId", tenantId);
        AddParameter(cmd, "year", year);
        return Convert.ToInt32(await cmd.ExecuteScalarAsync(ct));
    }

    private static void AddParameter(DbCommand cmd, string name, object value)
    {
        var p = cmd.CreateParameter();
        p.ParameterName = name;
        p.Value = value;
        cmd.Parameters.Add(p);
    }

    private async Task<int> NextInMemoryAsync(Guid tenantId, int year, CancellationToken ct)
    {
        // Check the change tracker first: during a batch import many rows share one
        // context and SaveChanges runs once at the end, so a just-created counter is
        // not yet queryable from the store. Local avoids creating duplicate counters.
        var counter = _db.InvoiceCounters.Local
                          .FirstOrDefault(c => c.TenantId == tenantId && c.Year == year)
                      ?? await _db.InvoiceCounters
                          .FirstOrDefaultAsync(c => c.TenantId == tenantId && c.Year == year, ct);

        if (counter is null)
        {
            counter = new InvoiceCounter { TenantId = tenantId, Year = year, LastNumber = 0 };
            _db.InvoiceCounters.Add(counter);
        }

        counter.LastNumber++;
        return counter.LastNumber;
    }
}
