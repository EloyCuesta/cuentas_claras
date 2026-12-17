using System.Net;
using CuentasClaras.Api.Auth;
using CuentasClaras.Api.Common;
using CuentasClaras.Api.Finance;
using CuentasClaras.Api.Tickets;
using CuentasClaras.Application.Auth;
using CuentasClaras.Application.Common;
using CuentasClaras.Application.Finance;
using CuentasClaras.Application.Health;
using CuentasClaras.Application.Tickets;
using CuentasClaras.Infrastructure.Auth;
using CuentasClaras.Infrastructure.Common;
using CuentasClaras.Infrastructure.Common.MySql;
using CuentasClaras.Infrastructure.Finance;
using CuentasClaras.Infrastructure.Health;
using CuentasClaras.Infrastructure.Tickets;

namespace CuentasClaras.Api.Composition;

/// <summary>El host no puede arrancar por su almacenamiento: el mensaje, en español y sin la contraseña, se enseña tal cual.</summary>
public sealed class StartupException(string message, Exception? inner = null) : Exception(message, inner);

/// <summary>Compone adaptadores y casos de uso a mano, una vez por host. ASP.NET solo gestiona el transporte.</summary>
public static class ApiHost
{
    /// <summary>
    /// Host sin base de datos, para las pruebas del transporte: salud usa <paramref name="storage"/> o falla; sin cookie,
    /// las rutas con sesión dan 401, y entrar o cualquier consulta da un error interno.
    /// </summary>
    public static WebApplication Create(HostSettings settings, IClock? clock = null,
        IStorageHealth? storage = null, string[]? args = null)
    {
        return Build(settings, new HostServices(clock ?? new SystemClock(), new UuidGenerator(),
            MySqlDatabase.Unconfigured(), storage ?? new UnconfiguredStorageHealth(), OwnedReader(Environment.GetEnvironmentVariable), OwnsReader: true), args);
    }

    /// <summary>El lector de tickets del host: el worker Node del OCR (CUENTAS_OCR_WORKER), que solo arranca al leer una imagen.</summary>
    private static NodeTicketReader OwnedReader(Func<string, string?> read) => new(OcrWorkerSettings.FromEnvironment(read));

    /// <summary>
    /// Host sobre una base ya abierta y migrada, para las pruebas de integración y el corpus HTTP: reloj, ids y lector de
    /// tickets sustituibles, como startApi en Express. Quien abrió la base la cierra; un lector que se pasa, también.
    /// </summary>
    public static WebApplication CreateWithDatabase(HostSettings settings, MySqlDatabase database, IClock? clock = null,
        IIdGenerator? ids = null, string[]? args = null, ITicketReader? reader = null)
    {
        return Build(settings, new HostServices(clock ?? new SystemClock(), ids ?? new UuidGenerator(),
            database, new MySqlStorageHealth(database), reader ?? OwnedReader(Environment.GetEnvironmentVariable), OwnsReader: reader is null), args);
    }

    /// <summary>
    /// Arranque real con CUENTAS_DB_*: sin CUENTAS_DB_USER el host arranca sin cuentas ni datos (salud responde 500); con
    /// él, abre MySQL, aplica las migraciones de database/mysql/ y siembra una base nueva. CUENTAS_CODIGO ya no se lee: si
    /// sigue en el entorno, lo avisa.
    /// </summary>
    public static async Task<WebApplication> CreateConfigured(HostSettings settings, Func<string, string?>? read = null,
        string[]? args = null, TextWriter? log = null, CancellationToken cancellationToken = default)
    {
        var clock = new SystemClock();
        log ??= Console.Out;
        read ??= Environment.GetEnvironmentVariable;
        if (read("CUENTAS_CODIGO") is not null)
            log.WriteLine("[api] CUENTAS_CODIGO ya no se usa: el acceso es con cuentas de usuario.");
        var database = MySqlSettings.FromEnvironment(read);
        if (database is null)
        {
            log.WriteLine("[api] Sin CUENTAS_DB_USER: no hay cuentas ni datos; /api/health responde 500 hasta configurar MySQL.");
            return Build(settings, new HostServices(clock, new UuidGenerator(), MySqlDatabase.Unconfigured(),
                new UnconfiguredStorageHealth(), OwnedReader(read), OwnsReader: true), args);
        }

        MySqlDatabase opened;
        int version;
        try
        {
            (opened, version) = await MySqlDatabase.Open(database, DefaultCategorySeed.Options(clock), cancellationToken);
        }
        catch (DatabaseSetupException error)
        {
            throw new StartupException(error.Message, error);
        }
        try
        {
            var app = Build(settings, new HostServices(clock, new UuidGenerator(), opened, new MySqlStorageHealth(opened),
                OwnedReader(read), OwnsReader: true), args);
            app.Lifetime.ApplicationStopped.Register(opened.Dispose);
            log.WriteLine($"[api] Base de datos MySQL: {database.Describe()} (esquema {version})");
            return app;
        }
        catch
        {
            await opened.DisposeAsync();
            throw;
        }
    }

    /// <summary>Las rutas que atiende el acceso y la salud antes que los módulos (ApiRouter).</summary>
    public static IReadOnlyList<(string Method, string Pattern)> HostRoutes { get; } =
        [("POST", "/api/auth/login"), ("POST", "/api/auth/logout"), ("GET", "/api/auth/me"), ("GET", "/api/health")];

    /// <summary>La tabla de rutas de los módulos, sin base de datos: para el inventario de las pruebas, nunca se ejecuta.</summary>
    public static ApiRouteTable ModuleRoutes()
    {
        var routes = new ApiRouteTable();
        MapModules(routes, new HostServices(new SystemClock(), new UuidGenerator(), MySqlDatabase.Unconfigured(), new UnconfiguredStorageHealth(),
            OwnedReader(_ => null)), new HostSettings());
        return routes;
    }

    /// <summary>
    /// Lo que comparten los módulos de un host: reloj, ids, la base de datos (abierta o sin configurar) y el lector de tickets
    /// (OwnsReader: el host lo cierra al pararse).
    /// </summary>
    private sealed record HostServices(IClock Clock, IIdGenerator Ids, MySqlDatabase Database, IStorageHealth Storage, ITicketReader Reader,
        bool OwnsReader = false);

    /// <summary>Compone cada módulo con sus adaptadores y registra sus rutas, en el orden de server/app.ts.</summary>
    private static void MapModules(ApiRouteTable routes, HostServices services, HostSettings settings)
    {
        var unitOfWork = new MySqlUnitOfWork(services.Database);

        // Las cuentas y el hogar: invitaciones, registro y recuperación (públicas) y los miembros (con sesión).
        AuthRoutes.Map(routes, AccountUseCases(services, settings, unitOfWork), settings.CookieSecure);

        // La lectura de tickets de Compras, con sesión: no guarda nada (POST /api/compras/leer).
        TicketRoutes.Map(routes, new ReadTicket(services.Reader, new Sha256Hasher(), services.Ids));

        // Las finanzas, con sesión.
        var financeStore = new MySqlFinanceStore(services.Database);
        FinanceRoutes.Map(routes, new FinanceUseCases(
            new FinanceQueries(financeStore, unitOfWork),
            new RestoreBackup(financeStore, unitOfWork),
            new ConfirmPurchase(financeStore, services.Clock, services.Ids, unitOfWork),
            new UpdatePurchase(financeStore, unitOfWork),
            new RenameProduct(financeStore, unitOfWork),
            new SaveMovement(financeStore, unitOfWork),
            new DeleteMovement(financeStore, unitOfWork),
            new MoveMovement(financeStore, services.Clock, unitOfWork),
            new SaveCategory(financeStore, unitOfWork),
            new DeleteCategory(financeStore, services.Clock, unitOfWork),
            new SaveRecurring(financeStore, services.Clock, services.Ids, unitOfWork),
            new DeleteRecurring(financeStore, unitOfWork),
            new GenerateOccurrences(financeStore, services.Clock, services.Ids, unitOfWork),
            new SetMeta(financeStore, unitOfWork),
            new SummaryQueries(financeStore, unitOfWork),
            new ImportBrowserData(financeStore, services.Clock, unitOfWork)));
    }

    /// <summary>Los casos de uso de las cuentas, con el buzón de archivos de CUENTAS_BUZON_DIR y la URL pública de los enlaces.</summary>
    private static AuthUseCases AccountUseCases(HostServices services, HostSettings settings, MySqlUnitOfWork unitOfWork)
    {
        var accounts = new MySqlAccountStore(services.Database);
        var sessions = new MySqlSessionStore(services.Database);
        var hashes = new RandomAccountTokens();
        var passwords = new IdentityPasswordHasher();
        var mail = new FileEmailSender(settings.MailDir, services.Clock);
        var householdData = new HouseholdDataEraser(services.Database);
        return new AuthUseCases(
            new CheckSession(sessions, accounts, hashes, services.Clock),
            new CheckInvitation(accounts, hashes, services.Clock),
            new AcceptInvitation(accounts, sessions, passwords, hashes, new RandomTokenGenerator(), new HouseholdCategorySeed(services.Database),
                services.Ids, services.Clock, unitOfWork),
            // Su propio almacén de intentos: pedir enlaces no gasta los intentos de entrar.
            new RequestPasswordReset(accounts, hashes, mail, new InMemoryAttemptStore(), services.Clock, unitOfWork, settings.PublicUrl),
            new ResetPassword(accounts, sessions, passwords, hashes, services.Ids, services.Clock, unitOfWork),
            Invitations(services, settings, unitOfWork),
            new GetHousehold(accounts, services.Clock),
            new RemoveMember(accounts, householdData, unitOfWork),
            new LeaveHousehold(accounts, householdData, unitOfWork),
            new CancelInvitation(accounts, services.Clock, unitOfWork));
    }

    /// <summary>Crear invitaciones: lo usan la ruta del titular y npm run invitar (AdminCommand).</summary>
    internal static CreateInvitation Invitations(IClock clock, MySqlDatabase database, HostSettings settings) =>
        new(new MySqlAccountStore(database), new RandomAccountTokens(), new FileEmailSender(settings.MailDir, clock), clock,
            new MySqlUnitOfWork(database), settings.PublicUrl);

    private static CreateInvitation Invitations(HostServices services, HostSettings settings, MySqlUnitOfWork unitOfWork) =>
        new(new MySqlAccountStore(services.Database), new RandomAccountTokens(), new FileEmailSender(settings.MailDir, services.Clock),
            services.Clock, unitOfWork, settings.PublicUrl);

    private static WebApplication Build(HostSettings settings, HostServices services, string[]? args)
    {
        // Las cuentas y las sesiones, en MySQL; los intentos, en memoria de este host.
        var accounts = new MySqlAccountStore(services.Database);
        var sessions = new MySqlSessionStore(services.Database);
        var hashes = new RandomAccountTokens();
        var login = new Login(accounts, sessions, new IdentityPasswordHasher(), new RandomTokenGenerator(), hashes,
            new InMemoryAttemptStore(), services.Clock, new MySqlUnitOfWork(services.Database));
        var logout = new Logout(sessions, hashes);
        var checkSession = new CheckSession(sessions, accounts, hashes, services.Clock);
        // El id del hogar personal no sale nunca del servidor: con su propio generador, no gasta los ids de ensayo del host.
        var openSpace = new OpenSpace(accounts, new HouseholdCategorySeed(services.Database), new UuidGenerator(), services.Clock,
            new MySqlUnitOfWork(services.Database));
        var health = new CheckHealth(services.Storage);

        var routes = new ApiRouteTable();
        MapModules(routes, services, settings);

        var builder = WebApplication.CreateBuilder(new WebApplicationOptions
        {
            Args = args ?? [],
            ApplicationName = typeof(Program).Assembly.GetName().Name,
        });
        builder.WebHost.ConfigureKestrel(options =>
        {
            options.AddServerHeader = false;
            // El lector cuenta bytes (también descomprimidos) y genera el sobre de error común.
            options.Limits.MaxRequestBodySize = null;
            options.Listen(IPAddress.Parse(settings.Host), settings.Port);
        });
        var app = builder.Build();
        // El worker del OCR se cierra con el host (si es suyo).
        if (services.OwnsReader && services.Reader is IAsyncDisposable owned)
            app.Lifetime.ApplicationStopping.Register(() => owned.DisposeAsync().AsTask().GetAwaiter().GetResult());
        var router = new ApiRouter(login, logout, checkSession, openSpace, health, routes, MySqlErrors.IsConstraintViolation, settings.CookieSecure);
        app.Run(router.Handle);
        return app;
    }
}
