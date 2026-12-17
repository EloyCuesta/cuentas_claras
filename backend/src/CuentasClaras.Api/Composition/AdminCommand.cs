using CuentasClaras.Application.Common;
using CuentasClaras.Infrastructure.Common;
using CuentasClaras.Infrastructure.Common.MySql;
using CuentasClaras.Infrastructure.Finance;

namespace CuentasClaras.Api.Composition;

/// <summary>
/// Las órdenes de administración que lanza Program en vez del host: hoy, <c>invitar &lt;correo&gt; [--hogar-inicial]</c>
/// (npm run invitar). Abre la base como el arranque (aplicando las migraciones), crea la invitación, la deja en el buzón
/// y dice en qué archivo está el enlace. Sale con 0 si la crea y con 1 si no.
/// </summary>
public static class AdminCommand
{
    public const string Name = "invitar";
    private const string Usage = "Uso: npm run invitar -- <correo> [--hogar-inicial]";

    public static async Task<int> Run(string[] args, Func<string, string?> read, TextWriter output, TextWriter error,
        CancellationToken cancellationToken = default)
    {
        var initial = args.Contains("--hogar-inicial", StringComparer.Ordinal);
        var rest = args.Where(arg => arg != "--hogar-inicial").ToArray();
        if (rest.Length != 1 || rest[0].StartsWith("--", StringComparison.Ordinal))
        {
            error.WriteLine(Usage);
            return 1;
        }
        try
        {
            var settings = HostSettings.FromEnvironment(read);
            var database = MySqlSettings.FromEnvironment(read);
            if (database is null)
            {
                error.WriteLine("Falta CUENTAS_DB_USER: para invitar hace falta la base de datos (README, «Preparar MySQL»).");
                return 1;
            }
            var clock = new SystemClock();
            var (opened, _) = await MySqlDatabase.Open(database, DefaultCategorySeed.Options(clock), cancellationToken);
            await using (opened)
            {
                var before = Files(settings.MailDir);
                var invitation = await ApiHost.Invitations(clock, opened, settings).FromCommandLine(rest[0], initial);
                var file = Files(settings.MailDir).Except(before).OrderBy(path => path, StringComparer.Ordinal).LastOrDefault() ?? settings.MailDir;
                output.WriteLine($"Invitación creada para {invitation.Correo}; el enlace está en {Path.GetFullPath(file)}.");
                return 0;
            }
        }
        catch (Exception problem) when (problem is AppError or ArgumentException or DatabaseSetupException)
        {
            error.WriteLine(problem.Message);
            return 1;
        }
    }

    private static string[] Files(string directory) => Directory.Exists(directory) ? Directory.GetFiles(directory) : [];
}
