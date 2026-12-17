using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text;
using CuentasClaras.Application.Auth;

namespace CuentasClaras.Infrastructure.Auth;

/// <summary>
/// Tokens de invitación, recuperación y sesión: 32 bytes de RandomNumberGenerator en base64url (43 caracteres, sin relleno),
/// y su SHA-256 en hexadecimal en minúsculas, que es lo único que se guarda.
/// </summary>
public sealed class RandomAccountTokens : IAccountTokens
{
    public string NewToken() => Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(32));

    public string Hash(string token) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
}
