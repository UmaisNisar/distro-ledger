using Microsoft.Extensions.Caching.Memory;

namespace DistroLedger.Api.Auth;

/// <summary>
/// Per-account failed-login lockout. Keys are "tenant:&lt;slug&gt;" / "admin:&lt;username&gt;" (lower-cased).
/// After <c>AccountFailureLimit</c> failures inside <c>AccountLockoutMinutes</c>, the account is
/// locked for that many minutes; a successful login clears the count. In-memory, per instance.
/// </summary>
public class LoginLockout
{
    public const string Message = "Too many attempts. Try again in a few minutes.";

    private sealed class Entry
    {
        public int Failures;
        public DateTime WindowStart;
        public DateTime? LockedUntil;
    }

    private readonly IMemoryCache _cache;
    private readonly int _limit;
    private readonly TimeSpan _window;

    public LoginLockout(IMemoryCache cache, IConfiguration config)
    {
        _cache = cache;
        _limit = config.GetValue("RateLimiting:AccountFailureLimit", 10);
        _window = TimeSpan.FromMinutes(config.GetValue("RateLimiting:AccountLockoutMinutes", 10));
    }

    public static string TenantKey(string slug) => "tenant:" + slug.Trim().ToLowerInvariant();
    public static string AdminKey(string username) => "admin:" + username.Trim().ToLowerInvariant();

    public bool IsLockedOut(string account) =>
        _cache.TryGetValue(CacheKey(account), out Entry? e) && e!.LockedUntil > DateTime.UtcNow;

    public void RecordFailure(string account)
    {
        var now = DateTime.UtcNow;
        var entry = _cache.GetOrCreate(CacheKey(account), _ => new Entry { WindowStart = now })!;
        lock (entry)
        {
            if (now - entry.WindowStart > _window)
            {
                entry.Failures = 0;
                entry.WindowStart = now;
            }
            if (++entry.Failures >= _limit) entry.LockedUntil = now + _window;
        }
        // Keep the entry until both the counting window and any lock have passed.
        _cache.Set(CacheKey(account), entry, (entry.LockedUntil ?? now) + _window);
    }

    public void Reset(string account) => _cache.Remove(CacheKey(account));

    private static string CacheKey(string account) => "login-lockout:" + account;
}
