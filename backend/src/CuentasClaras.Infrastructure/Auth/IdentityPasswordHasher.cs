using CuentasClaras.Application.Auth;
using Microsoft.AspNetCore.Identity;

namespace CuentasClaras.Infrastructure.Auth;

/// <summary>
/// Las contraseñas con el PasswordHasher de ASP.NET Core Identity (PBKDF2 con sal, el formato V3), sin UserManager: las
/// cuentas las guarda MySqlAccountStore. Una contraseña vale con 12 a 200 caracteres, sin exigir dígitos, mayúsculas ni
/// símbolos.
/// </summary>
public sealed class IdentityPasswordHasher : IPasswordHasher
{
    public const int MinLength = 12;
    public const int MaxLength = 200;

    private static readonly PasswordHasher<Account> Hasher = new();

    public string Hash(string password) => Hasher.HashPassword(Account.Instance, password);

    public bool Verify(string hash, string password)
    {
        if (string.IsNullOrEmpty(hash)) return false;
        try
        {
            return Hasher.VerifyHashedPassword(Account.Instance, hash, password) != PasswordVerificationResult.Failed;
        }
        catch (FormatException)
        {
            // Un hash que no es Base64 no es de esta contraseña.
            return false;
        }
    }

    public IReadOnlyList<string> Validate(string password)
    {
        // Caracteres, no unidades UTF-16: una pareja sustituta (un emoji) cuenta uno.
        var characters = 0;
        for (var index = 0; index < password.Length; index++)
        {
            characters++;
            if (char.IsHighSurrogate(password[index]) && index + 1 < password.Length && char.IsLowSurrogate(password[index + 1])) index++;
        }
        if (characters < MinLength) return ["La contraseña necesita al menos 12 caracteres."];
        if (characters > MaxLength) return ["La contraseña puede tener como máximo 200 caracteres."];
        return [];
    }

    /// <summary>PasswordHasher pide un tipo de usuario; el V3 no lo usa.</summary>
    private sealed class Account
    {
        public static readonly Account Instance = new();
    }
}
