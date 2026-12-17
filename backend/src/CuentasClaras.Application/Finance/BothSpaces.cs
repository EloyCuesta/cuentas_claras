using CuentasClaras.Application.Common;

namespace CuentasClaras.Application.Finance;

/// <summary>
/// Lo que necesita una operación de finanzas que mira los dos hogares de la cuenta (el compartido y el personal): bloquear
/// las dos filas de households en orden ordinal de id, el mismo orden que usan quitar y salir del hogar (Auth), para que
/// dos operaciones que cruzan los hogares no se esperen en círculo.
/// </summary>
internal static class BothSpaces
{
    /// <summary>
    /// Dentro de una transacción ya abierta (sin bloqueo propio) toma la fila de cada hogar, en orden, y devuelve el trabajo
    /// ya con el hogar y el espacio de la petición. Sin el otro hogar (<see cref="HouseholdScope.Other"/> null), bloquea solo el actual.
    /// </summary>
    public static async Task<T> Lock<T>(IUnitOfWork unitOfWork, Func<Task<T>> work)
    {
        var current = HouseholdScope.Current;
        var space = HouseholdScope.Space;
        var other = HouseholdScope.Other;
        return await unitOfWork.Run(async () =>
        {
            var ids = other is null ? [current] : new[] { current, other }.Order(StringComparer.Ordinal).ToArray();
            foreach (var id in ids)
            {
                // El bloqueo de Finance es la fila del hogar abierto: se abre cada uno para tomarla.
                using (HouseholdScope.Enter(id, id == current ? space : Opposite(space), id == current ? other : current))
                    await unitOfWork.Run(() => Task.FromResult(0), LockName.Finance);
            }
            return await work();
        });
    }

    /// <summary>El nombre del otro espacio: «personal» si se está en «hogar», y al revés.</summary>
    public static string Opposite(string space) => space == "hogar" ? "personal" : "hogar";

    /// <summary>El 409 de un ticket que ya está en <paramref name="space"/>, el otro espacio de la cuenta: no dice de quién es.</summary>
    public static AppError TicketElsewhere(string space) =>
        new("CONFLICT", $"Este ticket ya está apuntado en tu espacio {(space == "hogar" ? "Hogar" : "Personal")}.");
}
