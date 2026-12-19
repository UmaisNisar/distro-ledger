namespace DistroLedger.Api.Auth;

public static class LoginRateLimit
{
    public const string PolicyName = "login";

    /// <summary>
    /// Partition key for the coarse per-IP flood brake on login endpoints: the LEFT-most
    /// X-Forwarded-For entry (the original client as reported to the first proxy), else
    /// RemoteIpAddress. The header is client-controlled, so spoofing only buys an attacker a
    /// bucket of their own; per-account lockout (<see cref="LoginLockout"/>) is the real defence.
    /// </summary>
    public static string ClientKey(HttpContext context)
    {
        var forwarded = context.Request.Headers["X-Forwarded-For"].ToString();
        var first = forwarded.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .FirstOrDefault();
        return !string.IsNullOrEmpty(first) ? first : context.Connection.RemoteIpAddress?.ToString() ?? "unknown";
    }
}
