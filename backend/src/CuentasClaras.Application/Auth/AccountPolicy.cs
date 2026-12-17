using CuentasClaras.Application.Common;
using CuentasClaras.Domain.Auth;

namespace CuentasClaras.Application.Auth;

/// <summary>Las reglas comunes de las cuentas: caducidades, validaciones y cuándo vale un token de un solo uso.</summary>
public static class AccountPolicy
{
    public const long InvitationMilliseconds = 7L * 24 * 60 * 60 * 1000;
    public const long RecoveryMilliseconds = 60L * 60 * 1000;
    public const int MaxNameLength = 80;
    public const int MaxEmailLength = 254;
    public const string Invitation = "invitacion";
    public const string Recovery = "recuperacion";

    /// <summary>El id público de una invitación: los 12 primeros caracteres del hash de su token.</summary>
    public static string InvitationId(string tokenHash) => tokenHash[..12];

    /// <summary>Un token de ese propósito, libre y sin caducar.</summary>
    public static bool IsUsable(AccountToken? token, string purpose, long now) =>
        token is not null && token.Purpose == purpose && token.UsedAt is null && token.ExpiresAt > now;

    /// <summary>La clave de un correo que parece un correo (texto@texto, sin espacios, hasta 254 caracteres).</summary>
    public static string EmailKey(string? email)
    {
        var key = AccountEmail.Key(email ?? "");
        var at = key.IndexOf('@');
        if (key.Length == 0 || key.Length > MaxEmailLength || at <= 0 || at == key.Length - 1 || key.Any(char.IsWhiteSpace))
            throw new AppError("VALIDATION", "Escribe un correo válido.");
        return key;
    }

    /// <summary>Un nombre (de persona o de hogar) sin espacios en los extremos; null si viene vacío.</summary>
    public static string? Name(string? value, string tooLong)
    {
        var name = (value ?? "").Trim();
        if (name.Length > MaxNameLength) throw new AppError("VALIDATION", tooLong);
        return name.Length == 0 ? null : name;
    }

    /// <summary>La contraseña nueva vale, o el primer motivo por el que no.</summary>
    public static void RequireValid(IPasswordHasher passwords, string? password)
    {
        var problems = passwords.Validate(password ?? "");
        if (problems.Count > 0) throw new AppError("VALIDATION", problems[0]);
    }
}
