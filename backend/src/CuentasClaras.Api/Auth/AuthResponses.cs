using System.Text.Json;
using CuentasClaras.Application.Auth;

namespace CuentasClaras.Api.Auth;

/// <summary>Lo que comparten las rutas de acceso: la respuesta de /me y los textos del cuerpo JSON.</summary>
public static class AuthResponses
{
    /// <summary>/api/auth/me, el login y el registro: quién eres y tu hogar, o invitado.</summary>
    public static object Me(SessionInfo? session) => session is null
        ? new { rol = "invitado" }
        : new
        {
            rol = "miembro",
            usuario = new { nombre = session.Name, correo = session.Email },
            hogar = new { nombre = session.HouseholdName, esTitular = session.IsTitular },
        };

    /// <summary>Un campo de texto del cuerpo; null si no hay cuerpo, si falta o si no es texto.</summary>
    public static string? Text(JsonElement body, string name) =>
        body.ValueKind == JsonValueKind.Object && body.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String
            ? value.GetString()
            : null;
}
