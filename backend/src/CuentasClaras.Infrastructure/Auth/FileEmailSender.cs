using System.Text;
using System.Text.RegularExpressions;
using CuentasClaras.Application.Auth;
using CuentasClaras.Application.Common;

namespace CuentasClaras.Infrastructure.Auth;

/// <summary>
/// El correo de la aplicación, escrito en archivos de una carpeta (CUENTAS_BUZON_DIR): no sale nada a Internet. Cada correo
/// es «&lt;ms&gt;-&lt;asunto-sin-espacios&gt;.txt» con «Para:», «Asunto:», una línea en blanco y el cuerpo. Nunca pisa otro:
/// si ya existe, añade «-2», «-3»…
/// </summary>
public sealed partial class FileEmailSender(string directory, IClock clock) : IEmailSender
{
    public async Task Send(string to, string subject, string body, CancellationToken ct)
    {
        Directory.CreateDirectory(directory);
        var name = $"{clock.NowMs()}-{FileName(subject)}";
        var text = $"Para: {to}\nAsunto: {subject}\n\n{body}";
        for (var copy = 1; ; copy++)
        {
            var path = Path.Combine(directory, copy == 1 ? $"{name}.txt" : $"{name}-{copy}.txt");
            try
            {
                await using var file = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None);
                await file.WriteAsync(Encoding.UTF8.GetBytes(text), ct);
                return;
            }
            catch (IOException) when (File.Exists(path))
            {
                // Otro correo en el mismo milisegundo y con el mismo asunto: el siguiente número.
            }
        }
    }

    /// <summary>El asunto con guiones en vez de espacios y sin lo que no vale en un nombre de archivo.</summary>
    private static string FileName(string subject)
    {
        var invalid = Path.GetInvalidFileNameChars();
        var clean = new string([.. subject.Where(character => !invalid.Contains(character))]);
        var name = Spaces().Replace(clean.Trim(), "-");
        return name.Length == 0 ? "correo" : name[..Math.Min(name.Length, 80)];
    }

    [GeneratedRegex(@"\s+")]
    private static partial Regex Spaces();
}
