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
    public static async Task Lock(IAccountStore accounts, SessionInfo session)
    {
        if (!await accounts.LockHousehold(session.HouseholdId)) throw new AppError("UNAUTHORIZED", "Inicia sesión para ver esta sección.");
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
public sealed class RemoveMember(IAccountStore accounts, IUnitOfWork unitOfWork)
{
    public async Task Execute(SessionInfo session, string memberId)
    {
        if (!session.IsTitular) throw new AppError("FORBIDDEN", "Solo el titular puede quitar a alguien del hogar.");
        if (memberId == session.UserId)
            throw new AppError("VALIDATION", "No puedes quitarte a ti: el titular no puede salir del hogar todavía.");
        await unitOfWork.Run(async () =>
        {
            await SharedHousehold.Lock(accounts, session);
            var member = await accounts.GetUser(memberId);
            if (member is null || member.HouseholdId != session.HouseholdId || !await accounts.DeleteUser(member.Id))
                throw new AppError("NOT_FOUND", "Esa persona ya no está en el hogar.");
        });
    }
}

/// <summary>Un miembro sale del hogar: su cuenta se borra con sus sesiones. El titular no puede salir todavía.</summary>
public sealed class LeaveHousehold(IAccountStore accounts, IUnitOfWork unitOfWork)
{
    public async Task Execute(SessionInfo session)
    {
        if (session.IsTitular) throw new AppError("VALIDATION", "El titular no puede salir del hogar todavía.");
        await unitOfWork.Run(async () =>
        {
            await SharedHousehold.Lock(accounts, session);
            await accounts.DeleteUser(session.UserId);
        });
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
