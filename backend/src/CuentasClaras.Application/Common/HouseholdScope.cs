namespace CuentasClaras.Application.Common;

/// <summary>
/// El hogar de la operación en curso. Lo abre el transporte con <see cref="Enter"/> antes de llamar al caso de uso y lo
/// leen los adaptadores (cada consulta de Finance filtra por él, y el bloqueo de Finance es su fila). Sigue el flujo
/// asíncrono (AsyncLocal): lo que se lanza dentro lo ve, y otra petición no.
/// </summary>
public static class HouseholdScope
{
    private static readonly AsyncLocal<string?> Household = new();

    /// <summary>Abre el hogar hasta Dispose, que devuelve el que hubiera antes.</summary>
    public static IDisposable Enter(string householdId)
    {
        ArgumentException.ThrowIfNullOrEmpty(householdId);
        var previous = Household.Value;
        Household.Value = householdId;
        return new Exit(previous);
    }

    /// <summary>El hogar abierto. Sin hogar, falla: un almacén nunca lee ni escribe «todo».</summary>
    public static string Current => Household.Value ?? throw new InvalidOperationException("Sin hogar en esta operación.");

    public static string? CurrentOrNull => Household.Value;

    private sealed class Exit(string? previous) : IDisposable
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
