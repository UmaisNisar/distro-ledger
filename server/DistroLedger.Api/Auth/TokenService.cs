using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using DistroLedger.Domain;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;

namespace DistroLedger.Api.Auth;

public class TokenService
{
    private readonly JwtOptions _opts;

    public TokenService(IOptions<JwtOptions> opts) => _opts = opts.Value;

    /// <summary>
    /// Issues a tenant token. Impersonation passes a short lifetime and the admin's username,
    /// which is carried as the <c>impersonatedBy</c> claim.
    /// </summary>
    public (string token, DateTime expiresAt) Create(
        Tenant tenant, TimeSpan? lifetime = null, string? impersonatedBy = null)
    {
        var expires = DateTime.UtcNow.Add(lifetime ?? TimeSpan.FromDays(_opts.ExpiryDays));
        var claims = new List<Claim>
        {
            new(AuthClaims.TenantId, tenant.Id.ToString()),
            new(AuthClaims.Slug, tenant.Slug),
            new(JwtRegisteredClaimNames.Sub, tenant.Id.ToString()),
            new(AuthClaims.PasswordChangedAt, TokenStamp.Of(tenant.PasswordChangedAt).ToString())
        };
        if (impersonatedBy is not null)
            claims.Add(new Claim(AuthClaims.ImpersonatedBy, impersonatedBy));

        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_opts.Secret));
        var creds = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);
        var token = new JwtSecurityToken(
            issuer: _opts.Issuer,
            audience: _opts.Audience,
            claims: claims,
            expires: expires,
            signingCredentials: creds);

        return (new JwtSecurityTokenHandler().WriteToken(token), expires);
    }

    /// <summary>
    /// Issues a platform-admin token (no tenant; carries the isAdmin claim). <paramref name="adminId"/>
    /// and <paramref name="passwordChangedAt"/> are set for database-backed admins and absent for
    /// the config fallback admin.
    /// </summary>
    public (string token, DateTime expiresAt) CreateAdmin(
        string username, Guid? adminId = null, DateTime? passwordChangedAt = null)
    {
        var expires = DateTime.UtcNow.AddDays(_opts.ExpiryDays);
        var claims = new List<Claim>
        {
            new(AuthClaims.IsAdmin, "true"),
            new(AuthClaims.AdminUsername, username),
            new(JwtRegisteredClaimNames.Sub, "admin:" + username)
        };
        if (adminId is not null)
            claims.Add(new Claim(AuthClaims.AdminId, adminId.Value.ToString()));
        if (passwordChangedAt is not null)
            claims.Add(new Claim(AuthClaims.PasswordChangedAt, TokenStamp.Of(passwordChangedAt.Value).ToString()));

        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_opts.Secret));
        var creds = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);
        var token = new JwtSecurityToken(
            issuer: _opts.Issuer,
            audience: _opts.Audience,
            claims: claims,
            expires: expires,
            signingCredentials: creds);

        return (new JwtSecurityTokenHandler().WriteToken(token), expires);
    }
}
