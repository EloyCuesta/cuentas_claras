namespace CuentasClaras.Application.Auth;

/// <summary>Cierra una sesión (la borra de MySQL); repetir el cierre o no aportar token siempre tiene éxito.</summary>
public sealed class Logout(ISessionStore sessions, IAccountTokens hashes)
{
    public async Task Execute(string? token)
    {
        if (!string.IsNullOrEmpty(token)) await sessions.Delete(hashes.Hash(token));
    }
}
