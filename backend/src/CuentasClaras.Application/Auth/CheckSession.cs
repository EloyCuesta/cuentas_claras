using CuentasClaras.Application.Common;

namespace CuentasClaras.Application.Auth;

/// <summary>Quién ha entrado y en qué hogar: lo que ApiRouter resuelve una vez por petición.</summary>
public sealed record SessionInfo(string UserId, string HouseholdId, string Name, string Email, string HouseholdName, bool IsTitular);

/// <summary>
/// Busca la sesión de la cookie (por su SHA-256) con caducidad absoluta: consultarla nunca la prolonga y una caducada se
/// borra. Una cuenta borrada, o que ya no es de ese hogar, no tiene sesión.
/// </summary>
public sealed class CheckSession(ISessionStore sessions, IAccountStore accounts, IAccountTokens hashes, IClock clock)
{
    public async Task<SessionInfo?> Execute(string? token)
    {
        if (string.IsNullOrEmpty(token)) return null;
        var hash = hashes.Hash(token);
        var row = await sessions.Find(hash);
        if (row is null) return null;
        if (row.ExpiresAt <= clock.NowMs())
        {
            await sessions.Delete(hash);
            return null;
        }
        var user = await accounts.GetUser(row.UserId);
        if (user is null || user.HouseholdId != row.HouseholdId) return null;
        var household = await accounts.GetHouseholdName(row.HouseholdId);
        if (household is null) return null;
        return new SessionInfo(user.Id, row.HouseholdId, user.Name, user.Email, household, user.Role == "titular");
    }
}
