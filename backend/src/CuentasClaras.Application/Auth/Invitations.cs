using CuentasClaras.Application.Common;

namespace CuentasClaras.Application.Auth;

/// <summary>Una invitación pendiente: el id público (12 caracteres del hash), el correo y cuándo caduca.</summary>
public sealed record InvitationView(string Id, string Correo, string Caduca);

/// <summary>Lo que dice una invitación válida antes de aceptarla: a qué correo va y a qué hogar (null: uno nuevo).</summary>
public sealed record InvitationCheckView(string Correo, string? Hogar);

/// <summary>
/// Crea una invitación de 7 días y la manda por correo con el enlace <c>PublicUrl/#invitacion/&lt;token&gt;</c>. Desde la
/// web, solo el titular invita a su hogar; desde la línea de órdenes (npm run invitar), a un hogar nuevo o como titular
/// del hogar inicial. La base solo guarda el hash del token.
/// </summary>
public sealed class CreateInvitation(
    IAccountStore accounts, IAccountTokens tokens, IEmailSender mail, IClock clock, IUnitOfWork unitOfWork, string publicUrl)
{
    public const string InitialHousehold = "hogar-inicial";

    public async Task<InvitationView> Execute(SessionInfo session, string? email)
    {
        if (!session.IsTitular) throw new AppError("FORBIDDEN", "Solo el titular puede invitar.");
        var key = AccountPolicy.EmailKey(email);
        return await Create(key, session.HouseholdId, "miembro", session.UserId, session.HouseholdName);
    }

    /// <summary>
    /// La invitación de npm run invitar: con <paramref name="initialHousehold"/>, como titular del hogar inicial (si no
    /// tiene ya titular); si no, a un hogar nuevo, del que será titular.
    /// </summary>
    public async Task<InvitationView> FromCommandLine(string email, bool initialHousehold)
    {
        var key = AccountPolicy.EmailKey(email);
        if (!initialHousehold) return await Create(key, null, "titular", null, null);
        string? name = null;
        return await Create(key, InitialHousehold, "titular", null, () => name!, async now =>
        {
            // La fila del hogar, lo primero: dos órdenes a la vez van en fila. Un titular, o una invitación de titular
            // pendiente, bastan para no crear otra.
            if (!await accounts.LockHousehold(InitialHousehold)) throw new AppError("NOT_FOUND", "No existe el hogar inicial.");
            name = await accounts.GetHouseholdName(InitialHousehold);
            if ((await accounts.ListMembers(InitialHousehold)).Any(member => member.Role == "titular")
                || (await accounts.ListPendingInvitations(InitialHousehold, now)).Any(token => token.Role == "titular"))
                throw new AppError("CONFLICT", "El hogar inicial ya tiene titular.");
        });
    }

    private Task<InvitationView> Create(string key, string? householdId, string role, string? createdBy, string? householdName) =>
        Create(key, householdId, role, createdBy, () => householdName, null);

    private async Task<InvitationView> Create(string key, string? householdId, string role, string? createdBy, Func<string?> householdName,
        Func<long, Task>? check)
    {
        var token = tokens.NewToken();
        var hash = tokens.Hash(token);
        var now = clock.NowMs();
        var expiresAt = now + AccountPolicy.InvitationMilliseconds;
        await unitOfWork.Run(async () =>
        {
            if (check is not null) await check(now);
            await accounts.InsertToken(
                new AccountToken(hash, AccountPolicy.Invitation, key, householdId, role, expiresAt, null), createdBy, Instants.ToIso(now));
        });
        // El correo sale después de guardar: nunca un enlace a una invitación que no existe.
        var to = householdName() is { } name ? $"«{name}»" : "un hogar nuevo";
        await mail.Send(key, "Invitación a Cuentas claras",
            $"Te han invitado a {to} en Cuentas claras.\n\nPara crear tu cuenta, abre este enlace antes de 7 días:\n" +
            $"{publicUrl}/#invitacion/{token}\n\nSi no esperabas esta invitación, no hagas nada.\n", CancellationToken.None);
        return new InvitationView(AccountPolicy.InvitationId(hash), key, Instants.ToIso(expiresAt));
    }
}

/// <summary>Comprueba una invitación sin gastarla: desconocida, usada o caducada dan el mismo 400.</summary>
public sealed class CheckInvitation(IAccountStore accounts, IAccountTokens tokens, IClock clock)
{
    public const string Invalid = "La invitación no es válida o ha caducado.";

    /// <summary>Solo lee, sin bloquear nada: quien la acepta vuelve a comprobarla con el token bloqueado.</summary>
    public async Task<InvitationCheckView> Execute(string? token)
    {
        var found = await accounts.GetToken(tokens.Hash(token ?? ""));
        if (!AccountPolicy.IsUsable(found, AccountPolicy.Invitation, clock.NowMs())) throw new AppError("VALIDATION", Invalid);
        var household = found!.HouseholdId is { } id ? await accounts.GetHouseholdName(id) : null;
        return new InvitationCheckView(found.EmailKey, household);
    }
}

/// <summary>
/// Acepta una invitación: crea la cuenta (con el correo ya confirmado, porque el enlace solo llegó a esa dirección), el
/// hogar nuevo con sus categorías si la invitación no era a uno, gasta el token y abre la sesión, todo o nada. Bloquea en
/// el orden de todas las cuentas (hogar → cuenta → token → sesiones): primero el hogar de la invitación, si existe, y
/// después el token, antes de leer nada más; dos aceptaciones a la vez crean una sola cuenta.
/// </summary>
public sealed class AcceptInvitation(
    IAccountStore accounts, ISessionStore sessions, IPasswordHasher passwords, IAccountTokens tokens, ITokenGenerator cookies,
    IHouseholdSeed seed, IIdGenerator ids, IClock clock, IUnitOfWork unitOfWork)
{
    public async Task<string> Execute(string? token, string? name, string? password, string? householdName, string? previousToken = null)
    {
        var person = AccountPolicy.Name(name, "El nombre puede tener como máximo 80 caracteres.")
            ?? throw new AppError("VALIDATION", "Escribe tu nombre.");
        var household = AccountPolicy.Name(householdName, "El nombre del hogar puede tener como máximo 80 caracteres.");
        AccountPolicy.RequireValid(passwords, password);
        // El hash cuesta: fuera de la transacción.
        var passwordHash = passwords.Hash(password!);
        var sessionToken = cookies.NewToken();

        var hash = tokens.Hash(token ?? "");
        // Sin bloquear y fuera de la transacción: solo para saber qué hogar bloquear antes que el token.
        var seen = await accounts.GetToken(hash);
        if (!AccountPolicy.IsUsable(seen, AccountPolicy.Invitation, clock.NowMs())) throw new AppError("VALIDATION", CheckInvitation.Invalid);

        await unitOfWork.Run(async () =>
        {
            if (seen!.HouseholdId is { } existing && !await accounts.LockHousehold(existing))
                throw new AppError("VALIDATION", CheckInvitation.Invalid);
            var found = await accounts.LockToken(hash);
            var now = clock.NowMs();
            var nowIso = Instants.ToIso(now);
            if (!AccountPolicy.IsUsable(found, AccountPolicy.Invitation, now) || found!.HouseholdId != seen.HouseholdId)
                throw new AppError("VALIDATION", CheckInvitation.Invalid);
            // De titular a un hogar que ya existe (bloqueado arriba): si ya tiene titular, la invitación ya no vale.
            if (found.HouseholdId is { } target && found.Role == "titular"
                && (await accounts.ListMembers(target)).Any(member => member.Role == "titular"))
                throw new AppError("VALIDATION", CheckInvitation.Invalid);
            if (await accounts.FindUserByEmail(found.EmailKey) is not null)
                throw new AppError("CONFLICT", "Ese correo ya tiene una cuenta.");

            var householdId = found.HouseholdId;
            var role = found.Role ?? "miembro";
            if (householdId is null)
            {
                householdId = ids.NewId();
                await accounts.InsertHousehold(householdId, household ?? $"Hogar de {person}", nowIso);
                await seed.Seed(householdId, nowIso);
                role = "titular";
            }
            var user = new AccountUser(ids.NewId(), found.EmailKey, found.EmailKey, person, passwordHash, ids.NewId(), true, householdId, role);
            await accounts.InsertUser(user, nowIso);
            if (!await accounts.MarkTokenUsed(hash, now)) throw new AppError("VALIDATION", CheckInvitation.Invalid);
            await sessions.Create(tokens.Hash(sessionToken), user.Id, householdId, now + Login.SessionMilliseconds);
            if (!string.IsNullOrEmpty(previousToken)) await sessions.Delete(tokens.Hash(previousToken));
        });
        return sessionToken;
    }
}
