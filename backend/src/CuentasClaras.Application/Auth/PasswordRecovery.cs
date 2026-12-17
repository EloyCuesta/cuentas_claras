using CuentasClaras.Application.Common;
using CuentasClaras.Domain.Auth;

namespace CuentasClaras.Application.Auth;

/// <summary>
/// «¿Has olvidado la contraseña?»: responde siempre lo mismo, exista o no el correo. Si existe, invalida los enlaces
/// anteriores y manda uno nuevo de 1 hora (<c>PublicUrl/#restablecer/&lt;token&gt;</c>). Limita las peticiones como el
/// acceso: 5 en 15 minutos por dispositivo y por correo.
/// </summary>
public sealed class RequestPasswordReset(
    IAccountStore accounts, IAccountTokens tokens, IEmailSender mail, IAttemptStore attempts, IClock clock, IUnitOfWork unitOfWork,
    string publicUrl)
{
    private readonly object gate = new();

    public async Task Execute(string? email, string ip)
    {
        var key = AccountEmail.Key(email ?? "");
        if (key.Length == 0) throw new AppError("VALIDATION", "Escribe tu correo.");
        Count(AttemptKeys.Ip(ip), AttemptKeys.Email(key));

        var token = tokens.NewToken();
        var created = await unitOfWork.Run(async () =>
        {
            // La cuenta, bloqueada lo primero: dos peticiones a la vez van en fila y la segunda revoca el enlace de la primera.
            if (await accounts.LockUserByEmail(key) is null) return false;
            var now = clock.NowMs();
            await accounts.RevokeTokens(AccountPolicy.Recovery, key, now);
            await accounts.InsertToken(new AccountToken(tokens.Hash(token), AccountPolicy.Recovery, key, null, null,
                now + AccountPolicy.RecoveryMilliseconds, null), null, Instants.ToIso(now));
            return true;
        });
        if (created)
            await mail.Send(key, "Cambiar la contraseña de Cuentas claras",
                "Alguien ha pedido cambiar la contraseña de tu cuenta de Cuentas claras.\n\nPara elegir una nueva, abre este enlace " +
                $"antes de 1 hora:\n{publicUrl}/#restablecer/{token}\n\nSi no lo has pedido tú, no hagas nada: tu contraseña no cambia.\n",
                CancellationToken.None);
    }

    /// <summary>Cuenta la petición; la sexta en 15 minutos desde el mismo dispositivo o con el mismo correo da 429.</summary>
    private void Count(params string[] keys)
    {
        lock (gate)
        {
            var now = clock.NowMs();
            var current = keys.Select(key =>
            {
                var entry = attempts.Get(key);
                if (entry is not null && AccessPolicy.AttemptsExpired(entry, now))
                {
                    attempts.Delete(key);
                    return null;
                }
                return entry;
            }).ToArray();
            var lockedUntil = current.Max(entry => entry?.LockedUntil ?? 0);
            if (lockedUntil > now)
            {
                var waitMs = lockedUntil - now;
                throw new AppError("TOO_MANY_ATTEMPTS",
                    $"Demasiadas peticiones. Vuelve a intentarlo dentro de {AccessPolicy.MinutesLeft(waitMs)} min.",
                    (int)Math.Ceiling(waitMs / 1000d));
            }
            for (var i = 0; i < keys.Length; i++) attempts.Set(keys[i], AccessPolicy.AfterFailure(current[i], now));
        }
    }
}

/// <summary>
/// Cambia la contraseña con un enlace de recuperación: de un solo uso, cambia el security stamp y cierra todas las
/// sesiones de esa cuenta. Bloquea en el orden de todas las cuentas: la cuenta y después el token (como RequestPasswordReset,
/// que bloquea la cuenta y revoca sus enlaces), así que usar un enlace mientras se pide otro no se interbloquea.
/// </summary>
public sealed class ResetPassword(
    IAccountStore accounts, ISessionStore sessions, IPasswordHasher passwords, IAccountTokens tokens, IIdGenerator ids, IClock clock,
    IUnitOfWork unitOfWork)
{
    public const string Invalid = "El enlace no es válido o ha caducado.";

    public async Task Execute(string? token, string? password)
    {
        AccountPolicy.RequireValid(passwords, password);
        var passwordHash = passwords.Hash(password!);
        var hash = tokens.Hash(token ?? "");
        // Sin bloquear y fuera de la transacción: solo para saber qué cuenta bloquear antes que el token.
        var seen = await accounts.GetToken(hash);
        if (!AccountPolicy.IsUsable(seen, AccountPolicy.Recovery, clock.NowMs())) throw new AppError("VALIDATION", Invalid);
        await unitOfWork.Run(async () =>
        {
            var user = await accounts.LockUserByEmail(seen!.EmailKey) ?? throw new AppError("VALIDATION", Invalid);
            var found = await accounts.LockToken(hash);
            var now = clock.NowMs();
            if (!AccountPolicy.IsUsable(found, AccountPolicy.Recovery, now) || found!.EmailKey != user.EmailKey)
                throw new AppError("VALIDATION", Invalid);
            await accounts.UpdatePassword(user.Id, passwordHash, ids.NewId());
            if (!await accounts.MarkTokenUsed(hash, now)) throw new AppError("VALIDATION", Invalid);
            await sessions.DeleteForUser(user.Id);
        });
    }
}
