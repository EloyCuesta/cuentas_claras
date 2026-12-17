using CuentasClaras.Application.Common;

namespace CuentasClaras.Application.Auth;

/// <summary>
/// El hogar en el que trabaja una petición con sesión: el del espacio que eligió («hogar» o «personal») y, al lado, el
/// otro hogar de la misma cuenta.
/// </summary>
public sealed record SpaceTarget(string HouseholdId, string Space, string? OtherHouseholdId);

/// <summary>
/// Resuelve el espacio de una petición con sesión (ApiRouter, por la cabecera X-Cuentas-Espacio). «hogar» es el hogar
/// compartido de la sesión y «personal», el hogar personal de la cuenta; el navegador nunca manda un id. La primera
/// petición de la cuenta, sea del espacio que sea, crea su hogar personal con sus 27 categorías; las demás solo lo leen.
/// </summary>
public sealed class OpenSpace(IAccountStore accounts, IHouseholdSeed seed, IIdGenerator ids, IClock clock, IUnitOfWork unitOfWork)
{
    public const string Shared = "hogar";
    public const string Personal = "personal";

    public async Task<SpaceTarget> Execute(SessionInfo session, string space)
    {
        if (space is not (Shared or Personal)) throw new AppError("VALIDATION", "El espacio no es válido.");
        // Lo normal: ya existe, y basta una lectura sin transacción.
        var personal = await accounts.GetPersonalHousehold(session.UserId) ?? await Create(session);
        return space == Personal
            ? new SpaceTarget(personal, Personal, session.HouseholdId)
            : new SpaceTarget(session.HouseholdId, Shared, personal);
    }

    /// <summary>
    /// En el orden global (hogar → cuenta): la fila del hogar compartido, la cuenta y, ya bloqueada, se vuelve a leer.
    /// Dos primeras peticiones a la vez esperan en la cuenta y la segunda encuentra el que creó la primera.
    /// </summary>
    private Task<string> Create(SessionInfo session) => unitOfWork.Run(async () =>
    {
        const string SignInFirst = "Inicia sesión para ver esta sección.";
        if (!await accounts.LockHousehold(session.HouseholdId)) throw new AppError("UNAUTHORIZED", SignInFirst);
        var user = await accounts.LockUser(session.UserId);
        if (user is null || user.HouseholdId != session.HouseholdId) throw new AppError("UNAUTHORIZED", SignInFirst);
        if (await accounts.GetPersonalHousehold(session.UserId) is { } existing) return existing;
        var id = ids.NewId();
        var now = clock.NowIso();
        await accounts.InsertPersonalHousehold(session.UserId, id, now);
        await seed.Seed(id, now);
        return id;
    });
}
