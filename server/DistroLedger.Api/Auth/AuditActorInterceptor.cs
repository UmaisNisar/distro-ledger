using System.Data.Common;
using System.Security.Claims;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Options;

namespace DistroLedger.Api.Auth;

/// <summary>
/// Sets the session GUC <c>app.actor</c> on every connection EF opens, which audit_capture()
/// records as changed_by. It is session-level, so it is ALWAYS set (empty string when nobody is
/// signed in) or a pooled connection would carry the previous request's actor. Registered for the
/// Npgsql provider only.
/// </summary>
public class AuditActorInterceptor : DbConnectionInterceptor
{
    private const string Sql = "SELECT set_config('app.actor', @actor, false)";
    private readonly IHttpContextAccessor _http;
    private readonly IOptions<AdminOptions> _admin;

    public AuditActorInterceptor(IHttpContextAccessor http, IOptions<AdminOptions> admin)
    {
        _http = http;
        _admin = admin;
    }

    public override void ConnectionOpened(DbConnection connection, ConnectionEndEventData eventData)
    {
        using var cmd = CreateCommand(connection);
        cmd.ExecuteNonQuery();
    }

    public override async Task ConnectionOpenedAsync(
        DbConnection connection, ConnectionEndEventData eventData, CancellationToken cancellationToken = default)
    {
        await using var cmd = CreateCommand(connection);
        await cmd.ExecuteNonQueryAsync(cancellationToken);
    }

    private DbCommand CreateCommand(DbConnection connection)
    {
        var cmd = connection.CreateCommand();
        cmd.CommandText = Sql;
        var p = cmd.CreateParameter();
        p.ParameterName = "actor";
        p.Value = AuditActor.For(_http.HttpContext?.User, _admin.Value);
        cmd.Parameters.Add(p);
        return cmd;
    }
}

/// <summary>Kept apart from the interceptor so it carries no EF Relational type dependency.</summary>
public static class AuditActor
{
    /// <summary>"admin:&lt;user&gt;" | "company:&lt;slug&gt;" | "admin:&lt;user&gt; as &lt;slug&gt;" | "".</summary>
    public static string For(ClaimsPrincipal? user, AdminOptions admin)
    {
        if (user?.Identity?.IsAuthenticated != true) return "";
        if (user.FindFirstValue(AuthClaims.IsAdmin) == "true")
            return "admin:" + (user.FindFirstValue(AuthClaims.AdminUsername) ?? admin.Username);

        var slug = user.FindFirstValue(AuthClaims.Slug);
        if (slug is null) return "";
        var by = user.FindFirstValue(AuthClaims.ImpersonatedBy);
        return by is null ? "company:" + slug : $"admin:{by} as {slug}";
    }
}
