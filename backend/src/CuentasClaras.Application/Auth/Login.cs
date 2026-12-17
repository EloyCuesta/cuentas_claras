using CuentasClaras.Application.Common;
using CuentasClaras.Domain.Auth;

namespace CuentasClaras.Application.Auth;

/// <summary>Las claves de los intentos: la IP y el correo normalizado, cada uno en su espacio.</summary>
public static class AttemptKeys
{
    public static string Ip(string ip) => "ip:" + ip;
    public static string Email(string email) => "correo:" + AccountEmail.Key(email);
}

/// <summary>
/// Entra con correo y contraseña y abre una sesión de 12 h en MySQL. Limita los fallos por IP y por correo (5 en 15
/// minutos); un correo que no existe responde igual que una contraseña equivocada. La operación completa va en una sección
/// crítica por host, para que cinco fallos simultáneos bloqueen también el sexto.
/// </summary>
public sealed class Login(
    IAccountStore accounts, ISessionStore sessions, IPasswordHasher passwords, ITokenGenerator tokens, IAccountTokens hashes,
    IAttemptStore attempts, IClock clock, IUnitOfWork unitOfWork)
{
    public const long SessionMilliseconds = AccessPolicy.SessionMilliseconds;

    private readonly SemaphoreSlim gate = new(1, 1);

    // Un correo que no existe también compara un hash, para tardar lo mismo que una contraseña equivocada.
    private readonly Lazy<string> absentHash = new(() => passwords.Hash(Guid.NewGuid().ToString("N")));

    public async Task<string> Execute(string email, string password, string ip, string? previousToken = null)
    {
        // Un cuerpo incompleto no cuenta como intento.
        if (string.IsNullOrWhiteSpace(email) || string.IsNullOrEmpty(password))
            throw new AppError("VALIDATION", "Escribe tu correo y tu contraseña.");
        var key = AccountEmail.Key(email);
        var ipKey = AttemptKeys.Ip(ip);
        var emailKey = AttemptKeys.Email(key);

        await gate.WaitAsync();
        try
        {
            var now = clock.NowMs();
            var byIp = CurrentAttempts(ipKey, now);
            var byEmail = CurrentAttempts(emailKey, now);
            var lockedUntil = Math.Max(byIp?.LockedUntil ?? 0, byEmail?.LockedUntil ?? 0);
            if (lockedUntil > now)
            {
                var waitMs = lockedUntil - now;
                throw new AppError("TOO_MANY_ATTEMPTS",
                    $"Demasiados intentos fallidos. Vuelve a intentarlo dentro de {AccessPolicy.MinutesLeft(waitMs)} min.",
                    (int)Math.Ceiling(waitMs / 1000d));
            }

            var user = await accounts.FindUserByEmail(key);
            var matches = passwords.Verify(user?.PasswordHash ?? absentHash.Value, password);
            if (user is null || !matches)
            {
                attempts.Set(ipKey, AccessPolicy.AfterFailure(byIp, now));
                attempts.Set(emailKey, AccessPolicy.AfterFailure(byEmail, now));
                throw new AppError("UNAUTHORIZED", "El correo o la contraseña no son correctos.");
            }

            var token = tokens.NewToken();
            var opened = await unitOfWork.Run(async () =>
            {
                // La contraseña se comprobó fuera de la transacción: si entretanto la cuenta cambió de contraseña (otro
                // sello) o desapareció, no se abre sesión. La cuenta se bloquea lo primero, así que un restablecimiento
                // posterior espera a este y cierra también esta sesión.
                var current = await accounts.LockUser(user.Id);
                if (current is null || current.SecurityStamp != user.SecurityStamp || current.HouseholdId != user.HouseholdId) return false;
                await sessions.DeleteExpired(now);
                await sessions.Create(hashes.Hash(token), user.Id, user.HouseholdId, now + SessionMilliseconds);
                // Solo un acceso correcto sustituye la sesión previa del navegador.
                if (!string.IsNullOrEmpty(previousToken)) await sessions.Delete(hashes.Hash(previousToken));
                return true;
            });
            if (!opened)
            {
                // Responde y cuenta como una contraseña equivocada: la que se escribió ya no es la de la cuenta.
                attempts.Set(ipKey, AccessPolicy.AfterFailure(byIp, now));
                attempts.Set(emailKey, AccessPolicy.AfterFailure(byEmail, now));
                throw new AppError("UNAUTHORIZED", "El correo o la contraseña no son correctos.");
            }
            attempts.Delete(ipKey);
            attempts.Delete(emailKey);
            return token;
        }
        finally
        {
            gate.Release();
        }
    }

    private Attempts? CurrentAttempts(string key, long now)
    {
        var entry = attempts.Get(key);
        if (entry is not null && AccessPolicy.AttemptsExpired(entry, now))
        {
            attempts.Delete(key);
            return null;
        }
        return entry;
    }
}
