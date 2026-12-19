using System.Security.Claims;
using DistroLedger.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

namespace DistroLedger.Api.Auth;

/// <summary>What a tenant token is checked against on every request.</summary>
public record TenantAuthState(bool IsSuspended, long PasswordStamp);

/// <summary>
/// Per-tenant cache of <see cref="TenantAuthState"/>, so every tenant request can be checked
/// without a DB hit. Entries live ~30 s; password reset, suspend, unsuspend and delete call
/// <see cref="Invalidate"/> so this instance sees the change at once (other instances catch up
/// within the TTL).
/// </summary>
public class TenantAuthCache
{
    private static readonly TimeSpan Ttl = TimeSpan.FromSeconds(30);
    private readonly IMemoryCache _cache;

    public TenantAuthCache(IMemoryCache cache) => _cache = cache;

    /// <summary>Null when the tenant no longer exists.</summary>
    public Task<TenantAuthState?> GetAsync(Guid tenantId, AppDbContext db, CancellationToken ct) =>
        _cache.GetOrCreateAsync(Key(tenantId), async entry =>
        {
            entry.AbsoluteExpirationRelativeToNow = Ttl;
            var row = await db.Tenants.Where(t => t.Id == tenantId)
                .Select(t => new { t.IsSuspended, t.PasswordChangedAt })
                .FirstOrDefaultAsync(ct);
            return row is null ? null : new TenantAuthState(row.IsSuspended, TokenStamp.Of(row.PasswordChangedAt));
        });

    public void Invalidate(Guid tenantId) => _cache.Remove(Key(tenantId));

    private static string Key(Guid tenantId) => "tenant-auth:" + tenantId;
}

public static class TenantSuspensionMiddleware
{
    public const string SuspendedMessage = "This account is suspended. Contact support.";

    /// <summary>
    /// For requests carrying a tenant token (including impersonation tokens): 401 when the company
    /// is gone or its password changed after the token was issued; 403 when it is suspended.
    /// Admin tokens carry no tenant id and are unaffected. Must run after UseAuthentication.
    /// </summary>
    public static IApplicationBuilder UseTenantTokenCheck(this IApplicationBuilder app) =>
        app.Use(async (context, next) =>
        {
            if (Guid.TryParse(context.User.FindFirstValue(AuthClaims.TenantId), out var tenantId))
            {
                var cache = context.RequestServices.GetRequiredService<TenantAuthCache>();
                var db = context.RequestServices.GetRequiredService<AppDbContext>();
                var state = await cache.GetAsync(tenantId, db, context.RequestAborted);

                if (state is null || TokenStamp.IsStale(context.User, state.PasswordStamp))
                {
                    context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                    return;
                }
                if (state.IsSuspended)
                {
                    context.Response.StatusCode = StatusCodes.Status403Forbidden;
                    await context.Response.WriteAsJsonAsync(new { message = SuspendedMessage });
                    return;
                }
            }
            await next(context);
        });
}

/// <summary>
/// Password-change stamp carried in tokens as the <c>pwdAt</c> claim, in unix MILLISECONDS
/// (seconds would let a token issued in the same second as a reset survive it).
/// </summary>
public static class TokenStamp
{
    public static long Of(DateTime passwordChangedAt) =>
        new DateTimeOffset(DateTime.SpecifyKind(passwordChangedAt, DateTimeKind.Utc)).ToUnixTimeMilliseconds();

    /// <summary>
    /// True when the token's stamp is older than <paramref name="current"/>. Tokens without the
    /// claim (issued before this feature) are treated as valid so a deploy logs nobody out.
    /// </summary>
    public static bool IsStale(ClaimsPrincipal user, long current) =>
        long.TryParse(user.FindFirstValue(AuthClaims.PasswordChangedAt), out var stamp) && stamp < current;
}
