using CuentasClaras.Application.Auth;
using CuentasClaras.Domain.Auth;

namespace CuentasClaras.Infrastructure.Auth;

/// <summary>Instantáneas inmutables de fallos por clave (la IP o el correo); no sobreviven al reinicio.</summary>
public sealed class InMemoryAttemptStore : IAttemptStore
{
    private readonly Dictionary<string, Attempts> attempts = new(StringComparer.Ordinal);
    private readonly object gate = new();

    public Attempts? Get(string key)
    {
        lock (gate) return attempts.GetValueOrDefault(key);
    }

    public void Set(string key, Attempts entry)
    {
        lock (gate) attempts[key] = entry;
    }

    public void Delete(string key)
    {
        lock (gate) attempts.Remove(key);
    }
}
