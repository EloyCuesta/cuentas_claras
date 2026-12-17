using System.Globalization;
using System.Net;

namespace CuentasClaras.Api.Composition;

/// <summary>
/// Configuración explícita por entorno; permite puerto cero solo para ensayos con un puerto libre. CookieSecure añade
/// Secure a la cookie (CUENTAS_COOKIE_SECURE=1, con HTTPS); MailDir es la carpeta del buzón de archivos
/// (CUENTAS_BUZON_DIR) y PublicUrl, la dirección de la web en los enlaces de los correos (CUENTAS_URL_PUBLICA).
/// </summary>
public sealed record HostSettings(string Host = "127.0.0.1", int Port = 3201, bool CookieSecure = false, string MailDir = ".buzon",
    string PublicUrl = "http://localhost:5173")
{
    public static HostSettings FromEnvironment(Func<string, string?>? read = null)
    {
        read ??= Environment.GetEnvironmentVariable;
        var host = read("CUENTAS_HOST") ?? "127.0.0.1";
        var portText = read("CUENTAS_PORT") ?? "3201";
        if (!int.TryParse(portText, NumberStyles.None, CultureInfo.InvariantCulture, out var port)
            || port is < 0 or > 65535)
            throw new ArgumentException("CUENTAS_PORT debe ser un puerto entre 0 y 65535.");
        if (!IPAddress.TryParse(host, out _))
            throw new ArgumentException("CUENTAS_HOST debe ser una dirección IP local válida.");
        var secure = read("CUENTAS_COOKIE_SECURE") switch
        {
            null or "" or "0" => false,
            "1" => true,
            _ => throw new ArgumentException("CUENTAS_COOKIE_SECURE solo puede ser 1 (la cookie solo viaja por HTTPS) o 0."),
        };
        var mailDir = read("CUENTAS_BUZON_DIR") is { Length: > 0 } dir ? dir : ".buzon";
        var publicUrl = read("CUENTAS_URL_PUBLICA") is { Length: > 0 } url ? url : "http://localhost:5173";
        if (!Uri.TryCreate(publicUrl, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https"))
            throw new ArgumentException("CUENTAS_URL_PUBLICA debe ser una dirección completa que empiece por http:// o https://.");
        return new HostSettings(host, port, secure, mailDir, publicUrl.TrimEnd('/'));
    }
}
