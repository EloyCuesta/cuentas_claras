namespace CuentasClaras.Application.Common;

/// <summary>
/// El hogar de la operación en curso. Lo abre el transporte con <see cref="Enter"/> antes de llamar al caso de uso y lo
/// leen los adaptadores (cada consulta de Finance filtra por él, y el bloqueo de Finance es su fila). Sigue el flujo
/// asíncrono (AsyncLocal): lo que se lanza dentro lo ve, y otra petición no. Con sesión, es el hogar del espacio que
/// eligió la petición (<see cref="Space"/>), y <see cref="Other"/> es el otro hogar de la misma cuenta.
/// </summary>
public static class HouseholdScope
{
    private sealed record Opened(string HouseholdId, string Space, string? Other);

    private static readonly AsyncLocal<Opened?> Household = new();

    /// <summary>
    /// Abre el hogar hasta Dispose, que devuelve el que hubiera antes. <paramref name="space"/> es «hogar» (el compartido)
    /// o «personal»; <paramref name="otherHouseholdId"/>, el otro hogar de la cuenta, si se conoce.
    /// </summary>
    public static IDisposable Enter(string householdId, string space = "hogar", string? otherHouseholdId = null)
    {
        ArgumentException.ThrowIfNullOrEmpty(householdId);
        if (space is not ("hogar" or "personal")) throw new ArgumentOutOfRangeException(nameof(space), space, "Espacio desconocido.");
        var previous = Household.Value;
        Household.Value = new Opened(householdId, space, otherHouseholdId);
        return new Exit(previous);
    }

    /// <summary>El hogar abierto. Sin hogar, falla: un almacén nunca lee ni escribe «todo».</summary>
    public static string Current => Household.Value?.HouseholdId ?? throw new InvalidOperationException("Sin hogar en esta operación.");

    public static string? CurrentOrNull => Household.Value?.HouseholdId;

    /// <summary>El espacio del hogar abierto: «hogar» o «personal». Sin hogar, falla como <see cref="Current"/>.</summary>
    public static string Space => Household.Value?.Space ?? throw new InvalidOperationException("Sin hogar en esta operación.");

    /// <summary>El otro hogar de la cuenta (el personal si se está en el Hogar, y al revés); null si no se abrió con él.</summary>
    public static string? Other => Household.Value?.Other;

    private sealed class Exit(Opened? previous) : IDisposable
    {
        private bool done;

        public void Dispose()
        {
            if (done) return;
            done = true;
            Household.Value = previous;
        }
    }
}
