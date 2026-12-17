using CuentasClaras.Application.Common;

namespace CuentasClaras.Application.Auth;

public sealed record MemberView(string Id, string Nombre, string Correo, bool EsTitular);

/// <summary>El hogar de la sesión: su nombre, sus miembros (el titular primero) y las invitaciones pendientes.</summary>
public sealed record HouseholdView(string Nombre, IReadOnlyList<MemberView> Miembros, IReadOnlyList<InvitationView> Invitaciones);

/// <summary>
/// /api/hogar* trabaja siempre en el hogar compartido de la sesión, aunque la petición venga del espacio Personal: por eso
/// sus escrituras bloquean esa fila (lo primero) y no la de HouseholdScope, que entonces sería la del hogar personal.
/// </summary>
internal static class SharedHousehold
{
    /// <summary>El 401 de siempre cuando la sesión ya no tiene hogar: el mismo texto en todo el módulo.</summary>
    public const string SignInFirst = "Inicia sesión para ver esta sección.";

    public static async Task Lock(IAccountStore accounts, SessionInfo session)
    {
        if (!await accounts.LockHousehold(session.HouseholdId)) throw new AppError("UNAUTHORIZED", SignInFirst);
    }

    /// <summary>
    /// Una escritura que borra una cuenta y su espacio personal. Lee el hogar personal de la cuenta (<paramref name="personalOf"/>)
    /// fuera de la transacción para saber qué bloquear; dentro bloquea las filas de households (el compartido de la sesión y
    /// el personal) en orden de id, antes de leer nada más, y vuelve a leerlo. Si cambió entre una lectura y otra (alguien
    /// creó el espacio) repite una vez. <paramref name="work"/> recibe el hogar personal (null si no tiene).
    /// </summary>
    public static async Task RunWithPersonal(
        IAccountStore accounts, IUnitOfWork unitOfWork, SessionInfo session, Func<Task<string?>> personalOf, Func<string?, Task> work)
    {
        for (var attempt = 0; attempt < 2; attempt++)
        {
            var personal = await personalOf();
            var done = await unitOfWork.Run(async () =>
            {
                string[] ids = personal is null ? [session.HouseholdId] : [.. new[] { session.HouseholdId, personal }.Order(StringComparer.Ordinal)];
                foreach (var id in ids)
                {
                    if (await accounts.LockHousehold(id)) continue;
                    if (id == session.HouseholdId) throw new AppError("UNAUTHORIZED", SignInFirst);
                    return false;
                }
                if (await personalOf() != personal) return false;
                await work(personal);
                return true;
            });
            if (done) return;
        }
        // Basta un reintento: users.personal_household_id solo pasa de null a un hogar una vez (OpenSpace, bajo el bloqueo del
        // hogar compartido) y vuelve a null solo al borrar la cuenta, así que la segunda lectura ya no cambia.
        throw new InvalidOperationException("El hogar personal de la cuenta cambió dos veces mientras se bloqueaba.");
    }

    /// <summary>Borra la cuenta; si tenía hogar personal, sus datos y su fila (la cuenta antes: su clave foránea apunta al hogar).</summary>
    public static async Task<bool> DeleteAccount(IAccountStore accounts, IHouseholdData data, string userId, string? personal)
    {
        if (!await accounts.DeleteUser(userId)) return false;
        if (personal is null) return true;
        await data.Erase(personal);
        await accounts.DeleteHousehold(personal);
        return true;
    }
}

/// <summary>GET /api/hogar: lo ve cualquier miembro.</summary>
public sealed class GetHousehold(IAccountStore accounts, IClock clock)
{
    public async Task<HouseholdView> Execute(SessionInfo session)
    {
        var members = (await accounts.ListMembers(session.HouseholdId))
            .OrderBy(member => member.Role == "titular" ? 0 : 1)
            .Select(member => new MemberView(member.Id, member.Name, member.Email, member.Role == "titular"))
            .ToList();
        var invitations = (await accounts.ListPendingInvitations(session.HouseholdId, clock.NowMs()))
            .Select(token => new InvitationView(AccountPolicy.InvitationId(token.TokenHash), token.EmailKey, Instants.ToIso(token.ExpiresAt)))
            .ToList();
        return new HouseholdView(session.HouseholdName, members, invitations);
    }
}

/// <summary>
/// El titular quita a alguien de su hogar: borra la cuenta y, con ella, sus sesiones (su siguiente petición da 401).
/// Alguien de otro hogar responde igual que alguien que no existe.
/// </summary>
public sealed class RemoveMember(IAccountStore accounts, IHouseholdData data, IUnitOfWork unitOfWork)
{
    public async Task Execute(SessionInfo session, string memberId)
    {
        if (!session.IsTitular) throw new AppError("FORBIDDEN", "Solo el titular puede quitar a alguien del hogar.");
        if (memberId == session.UserId)
            throw new AppError("VALIDATION", "No puedes quitarte a ti: el titular no puede salir del hogar todavía.");
        // Solo se mira (y se bloquea) el espacio personal de alguien de este hogar: lo de otro responde como lo que no existe.
        async Task<string?> PersonalOf() =>
            await accounts.GetUser(memberId) is { } member && member.HouseholdId == session.HouseholdId
                ? await accounts.GetPersonalHousehold(memberId)
                : null;
        await SharedHousehold.RunWithPersonal(accounts, unitOfWork, session, PersonalOf, async personal =>
        {
            var member = await accounts.GetUser(memberId);
            if (member is null || member.HouseholdId != session.HouseholdId
                || !await SharedHousehold.DeleteAccount(accounts, data, member.Id, personal))
                throw new AppError("NOT_FOUND", "Esa persona ya no está en el hogar.");
        });
    }
}

/// <summary>
/// Un miembro sale del hogar: su cuenta se borra con sus sesiones y su espacio personal con todo lo que apuntó en él (lo del
/// Hogar se queda). El titular no puede salir todavía.
/// </summary>
public sealed class LeaveHousehold(IAccountStore accounts, IHouseholdData data, IUnitOfWork unitOfWork)
{
    public async Task Execute(SessionInfo session)
    {
        if (session.IsTitular) throw new AppError("VALIDATION", "El titular no puede salir del hogar todavía.");
        await SharedHousehold.RunWithPersonal(accounts, unitOfWork, session, () => accounts.GetPersonalHousehold(session.UserId),
            personal => SharedHousehold.DeleteAccount(accounts, data, session.UserId, personal));
    }
}

/// <summary>El titular cancela una invitación pendiente de su hogar, por su id de 12 caracteres.</summary>
public sealed class CancelInvitation(IAccountStore accounts, IClock clock, IUnitOfWork unitOfWork)
{
    public async Task Execute(SessionInfo session, string invitationId)
    {
        if (!session.IsTitular) throw new AppError("FORBIDDEN", "Solo el titular puede cancelar invitaciones.");
        await unitOfWork.Run(async () =>
        {
            await SharedHousehold.Lock(accounts, session);
            var pending = await accounts.ListPendingInvitations(session.HouseholdId, clock.NowMs());
            var match = invitationId.Length == 12
                ? pending.FirstOrDefault(token => AccountPolicy.InvitationId(token.TokenHash) == invitationId)
                : null;
            if (match is null || !await accounts.DeleteToken(match.TokenHash, session.HouseholdId))
                throw new AppError("NOT_FOUND", "Esa invitación ya no existe.");
        });
    }
}
