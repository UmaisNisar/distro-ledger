namespace DistroLedger.Domain;

/// <summary>
/// A platform administrator (operator of the SaaS, not a company user). Not tenant-scoped.
/// Username is stored lower-cased so lookups are case-insensitive.
/// </summary>
public class PlatformAdmin
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Username { get; set; } = string.Empty;
    public string PasswordHash { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    /// <summary>Set on every password change; tokens issued before it are rejected.</summary>
    public DateTime PasswordChangedAt { get; set; } = DateTime.UtcNow;
    public DateTime? LastLoginAt { get; set; }
}
