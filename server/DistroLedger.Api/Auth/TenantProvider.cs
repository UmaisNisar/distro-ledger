using System.Security.Claims;
using DistroLedger.Infrastructure;

namespace DistroLedger.Api.Auth;

/// <summary>Resolves the current tenant id from the authenticated JWT.</summary>
public class TenantProvider : ITenantProvider
{
    private readonly IHttpContextAccessor _accessor;

    public TenantProvider(IHttpContextAccessor accessor) => _accessor = accessor;

    public Guid? TenantId
    {
        get
        {
            var value = _accessor.HttpContext?.User.FindFirstValue(AuthClaims.TenantId);
            return Guid.TryParse(value, out var id) ? id : null;
        }
    }
}

public static class AuthClaims
{
    public const string TenantId = "tenantId";
    public const string Slug = "slug";
    public const string IsAdmin = "isAdmin";
    public const string AdminUsername = "adminUsername";
    /// <summary>Present only for database-backed admins (absent for the config fallback admin).</summary>
    public const string AdminId = "adminId";
    /// <summary>On tenant tokens issued by admin impersonation: the admin's username.</summary>
    public const string ImpersonatedBy = "impersonatedBy";
    /// <summary>Password-change stamp (unix ms) the token was issued against; see TokenStamp.</summary>
    public const string PasswordChangedAt = "pwdAt";
    public const string AdminPolicy = "Admin";
}
