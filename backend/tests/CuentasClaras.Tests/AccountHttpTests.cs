using System.Diagnostics;
using System.Text.Json;
using System.Text.RegularExpressions;
using CuentasClaras.Api.Composition;
using CuentasClaras.Application.Auth;
using CuentasClaras.Infrastructure.Auth;
using CuentasClaras.Infrastructure.Common.MySql;

namespace CuentasClaras.Tests;

/// <summary>
/// Invitaciones, registro, recuperación y miembros del hogar sobre Kestrel y MySQL reales (bases cuentas_test_*), con reloj
/// falso y el buzón en una carpeta temporal: los enlaces se leen de los correos, como haría la persona.
/// </summary>
[Trait("Categoria", TestDatabase.Category)]
public sealed partial class AccountHttpTests
{
    private const string BadInvitation = "La invitación no es válida o ha caducado.";
    private const string BadLink = "El enlace no es válido o ha caducado.";
    private const string NewPassword = "otra-contraseña-larga";
    private const long Day = 24L * 60 * 60 * 1000;

    [Fact]
    public async Task Invitacion_caducada_usada_o_inventada_dan_el_mismo_400()
    {
        await using var env = await Env.Create();
        var token = await env.Invite("ana@ejemplo.test");
        Assert.Equal("ana@ejemplo.test", (await env.Guest.Data("POST", "/api/auth/invitacion", new { token })).GetProperty("correo").GetString());
        Assert.Equal("Mi hogar", (await env.Guest.Data("POST", "/api/auth/invitacion", new { token })).GetProperty("hogar").GetString());
        await env.Register(env.Guest, token, "Ana");

        // Usada.
        await env.Guest.Fails("POST", "/api/auth/invitacion", new { token }, 400, "VALIDATION", BadInvitation, guest: true);
        await env.Guest.Fails("POST", "/api/auth/registro", new { token, nombre = "Otra", contrasena = TestApi.Password }, 400, "VALIDATION",
            BadInvitation, guest: true);
        // Inventada.
        await env.Guest.Fails("POST", "/api/auth/invitacion", new { token = "inventada" }, 400, "VALIDATION", BadInvitation, guest: true);
        // Caducada: siete días justos después ya no vale.
        var late = await env.Invite("luis@ejemplo.test");
        env.Clock.Now += 7 * Day - 1;
        await env.Guest.Data("POST", "/api/auth/invitacion", new { token = late });
        env.Clock.Now += 1;
        await env.Guest.Fails("POST", "/api/auth/invitacion", new { token = late }, 400, "VALIDATION", BadInvitation, guest: true);
        await env.Guest.Fails("POST", "/api/auth/registro", new { token = late, nombre = "Luis", contrasena = TestApi.Password }, 400,
            "VALIDATION", BadInvitation, guest: true);
        // Sin token.
        await env.Guest.Fails("POST", "/api/auth/invitacion", new { }, 400, "VALIDATION", BadInvitation, guest: true);
    }

    [Fact]
    public async Task Registro_de_hogar_nuevo_siembra_27_categorias_y_entra()
    {
        await using var env = await Env.Create();
        var token = await env.NewHouseholdInvitation("ana@ejemplo.test");
        var check = await env.Guest.Data("POST", "/api/auth/invitacion", new { token });
        Assert.Equal(JsonValueKind.Null, check.GetProperty("hogar").ValueKind);

        // Una contraseña corta no gasta la invitación.
        await env.Guest.Fails("POST", "/api/auth/registro", new { token, nombre = "Ana", contrasena = "corta" }, 400, "VALIDATION",
            "La contraseña necesita al menos 12 caracteres.", guest: true);
        await env.Guest.Fails("POST", "/api/auth/registro", new { token, nombre = "  ", contrasena = TestApi.Password }, 400, "VALIDATION",
            "Escribe tu nombre.", guest: true);

        var me = await env.Register(env.Guest, token, "Ana", "Casa de Ana");
        var expected = JsonSerializer.SerializeToElement(new
        {
            rol = "miembro", usuario = new { nombre = "Ana", correo = "ana@ejemplo.test" }, hogar = new { nombre = "Casa de Ana", esTitular = true },
        });
        Assert.True(JsonElement.DeepEquals(expected, me), me.ToString());
        Assert.Equal(27, (await env.Guest.Data("GET", "/api/data")).GetProperty("categories").GetArrayLength());
        var household = (string)(await env.Test.Scalar("SELECT household_id FROM users WHERE email_key = 'ana@ejemplo.test'"))!;
        Assert.NotEqual("hogar-inicial", household);
        Assert.Equal(27L, await env.Test.Scalar("SELECT COUNT(*) FROM categories WHERE household_id = ?", household));
        Assert.Equal(1L, Convert.ToInt64(await env.Test.Scalar("SELECT email_confirmed FROM users WHERE email_key = 'ana@ejemplo.test'")));

        // Sin nombre de hogar: «Hogar de <nombre>».
        var other = await env.NewHouseholdInvitation("luis@ejemplo.test");
        await using var luis = await env.Host();
        var luisMe = await env.Register(luis, other, "Luis");
        Assert.Equal("Hogar de Luis", luisMe.GetProperty("hogar").GetProperty("nombre").GetString());
        // El registro ya existente da 409 aunque la invitación sea buena.
        var again = await env.NewHouseholdInvitation("luis@ejemplo.test");
        await env.Guest.Fails("POST", "/api/auth/registro", new { token = again, nombre = "Luis", contrasena = TestApi.Password }, 409,
            "CONFLICT", "Ese correo ya tiene una cuenta.", guest: true);
    }

    [Fact]
    public async Task Registro_en_un_hogar_existente_ve_los_datos_de_ese_hogar()
    {
        await using var env = await Env.Create();
        await env.Owner.Data("PUT", "/api/meta/lastBackupAt", new { value = "2026-12-17T10:00:00.000Z" });
        var token = await env.Invite("ana@ejemplo.test");
        var me = await env.Register(env.Guest, token, "Ana");
        Assert.Equal("Mi hogar", me.GetProperty("hogar").GetProperty("nombre").GetString());
        Assert.False(me.GetProperty("hogar").GetProperty("esTitular").GetBoolean());
        Assert.Equal("2026-12-17T10:00:00.000Z", (await env.Guest.Data("GET", "/api/meta/lastBackupAt")).GetProperty("value").GetString());
        // Y entra después con su correo y su contraseña.
        await env.Guest.SignInAs("Ana@Ejemplo.test", TestApi.Password);
    }

    [Fact]
    public async Task La_misma_invitacion_aceptada_dos_veces_a_la_vez_crea_una_sola_cuenta()
    {
        await using var env = await Env.Create();
        var token = await env.NewHouseholdInvitation("ana@ejemplo.test");
        var body = new { token, nombre = "Ana", contrasena = TestApi.Password };
        var results = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => env.Guest.Call("POST", "/api/auth/registro", body, guest: true)));
        Assert.Equal(1, results.Count(result => result.Status == 200));
        Assert.All(results.Where(result => result.Status != 200), result =>
            Assert.Equal(BadInvitation, result.Body.GetProperty("error").GetProperty("message").GetString()));
        Assert.Equal(1L, await env.Test.Scalar("SELECT COUNT(*) FROM users WHERE email_key = 'ana@ejemplo.test'"));
        Assert.Equal(2L, await env.Test.Scalar("SELECT COUNT(*) FROM households"));
    }

    [Fact]
    public async Task Recuperar_responde_igual_con_correo_inexistente_y_no_escribe_correo()
    {
        await using var env = await Env.Create();
        var missing = await env.Guest.Call("POST", "/api/auth/recuperar", new { correo = "nadie@ejemplo.test" }, guest: true);
        var existing = await env.Guest.Call("POST", "/api/auth/recuperar", new { correo = " Prueba@Ejemplo.test " }, guest: true);
        Assert.Equal(200, missing.Status);
        Assert.True(JsonElement.DeepEquals(missing.Body, existing.Body), $"{missing.Body} {existing.Body}");
        Assert.Equal(JsonValueKind.Null, existing.Body.GetProperty("data").ValueKind);
        var mails = env.Mails();
        Assert.Single(mails);
        Assert.StartsWith("Para: prueba@ejemplo.test\n", File.ReadAllText(mails[0]).Replace("\r\n", "\n"));
        await env.Guest.Fails("POST", "/api/auth/recuperar", new { correo = "" }, 400, "VALIDATION", "Escribe tu correo.", guest: true);
        // Cinco peticiones desde el mismo dispositivo bastan: la sexta espera (el 400 no cuenta).
        for (var i = 0; i < 2; i++) await env.Guest.Data("POST", "/api/auth/recuperar", new { correo = "nadie@ejemplo.test" });
        var limited = await env.Guest.Call("POST", "/api/auth/recuperar", new { correo = "nadie@ejemplo.test" }, guest: true);
        Assert.Equal(200, limited.Status);
        await env.Guest.Fails("POST", "/api/auth/recuperar", new { correo = "nadie@ejemplo.test" }, 429, "TOO_MANY_ATTEMPTS",
            "Demasiadas peticiones. Vuelve a intentarlo dentro de 15 min.", guest: true);
    }

    [Fact]
    public async Task Un_enlace_de_recuperacion_nuevo_invalida_el_anterior()
    {
        await using var env = await Env.Create();
        var first = await env.Recover(TestApi.Email);
        env.Clock.Now += 1;
        var second = await env.Recover(TestApi.Email);
        await env.Guest.Fails("POST", "/api/auth/restablecer", new { token = first, contrasena = NewPassword }, 400, "VALIDATION", BadLink, guest: true);
        await env.Guest.Data("POST", "/api/auth/restablecer", new { token = second, contrasena = NewPassword });
        await env.Guest.SignInAs(TestApi.Email, NewPassword);
        await env.Guest.Fails("POST", "/api/auth/login", new { correo = TestApi.Email, contrasena = TestApi.Password }, 401, "UNAUTHORIZED",
            "El correo o la contraseña no son correctos.", guest: true);
    }

    [Fact]
    public async Task Restablecer_dos_veces_con_el_mismo_enlace_da_400()
    {
        await using var env = await Env.Create();
        var stamp = (string)(await env.Test.Scalar("SELECT security_stamp FROM users WHERE id = ?", TestApi.UserId))!;
        var token = await env.Recover(TestApi.Email);
        // Una contraseña corta no gasta el enlace.
        await env.Guest.Fails("POST", "/api/auth/restablecer", new { token, contrasena = "corta" }, 400, "VALIDATION",
            "La contraseña necesita al menos 12 caracteres.", guest: true);
        await env.Guest.Data("POST", "/api/auth/restablecer", new { token, contrasena = NewPassword });
        await env.Guest.Fails("POST", "/api/auth/restablecer", new { token, contrasena = "una-tercera-contraseña" }, 400, "VALIDATION", BadLink, guest: true);
        // Restablecer cierra las sesiones abiertas de esa cuenta.
        await env.Owner.Fails("GET", "/api/data", null, 401, "UNAUTHORIZED", "Inicia sesión para ver esta sección.");
        Assert.NotEqual(stamp, (string)(await env.Test.Scalar("SELECT security_stamp FROM users WHERE id = ?", TestApi.UserId))!);
        // El enlace caduca a la hora.
        var late = await env.Recover(TestApi.Email);
        env.Clock.Now += 60 * 60 * 1000;
        await env.Guest.Fails("POST", "/api/auth/restablecer", new { token = late, contrasena = "una-tercera-contraseña" }, 400, "VALIDATION", BadLink, guest: true);
        await env.Guest.Fails("POST", "/api/auth/restablecer", new { token = "inventado", contrasena = "una-tercera-contraseña" }, 400, "VALIDATION", BadLink, guest: true);
    }

    [Fact]
    public async Task Solo_el_titular_invita_y_quita()
    {
        await using var env = await Env.Create();
        var invitation = await env.Invite("ana@ejemplo.test");
        await env.Register(env.Guest, invitation, "Ana");
        var member = env.Guest;
        await member.Fails("POST", "/api/hogar/invitaciones", new { correo = "luis@ejemplo.test" }, 403, "FORBIDDEN", "Solo el titular puede invitar.");
        await member.Fails("DELETE", $"/api/hogar/miembros/{TestApi.UserId}", null, 403, "FORBIDDEN", "Solo el titular puede quitar a alguien del hogar.");

        var pending = await env.Owner.Data("POST", "/api/hogar/invitaciones", new { correo = "Luis@Ejemplo.test" }, 201);
        Assert.Equal("luis@ejemplo.test", pending.GetProperty("correo").GetString());
        Assert.Equal(12, pending.GetProperty("id").GetString()!.Length);
        Assert.Equal(Instants(env.Clock.Now + 7 * Day), pending.GetProperty("caduca").GetString());
        await member.Fails("DELETE", $"/api/hogar/invitaciones/{pending.GetProperty("id").GetString()}", null, 403, "FORBIDDEN",
            "Solo el titular puede cancelar invitaciones.");
        await env.Owner.Fails("POST", "/api/hogar/invitaciones", new { correo = "sin-arroba" }, 400, "VALIDATION", "Escribe un correo válido.");

        var household = await member.Data("GET", "/api/hogar");
        Assert.Equal("Mi hogar", household.GetProperty("nombre").GetString());
        var members = household.GetProperty("miembros").EnumerateArray().ToArray();
        Assert.Equal([TestApi.Email, "ana@ejemplo.test"], members.Select(m => m.GetProperty("correo").GetString()));
        Assert.True(members[0].GetProperty("esTitular").GetBoolean());
        Assert.Equal(TestApi.Name, members[0].GetProperty("nombre").GetString());
        Assert.Equal(TestApi.UserId, members[0].GetProperty("id").GetString());
        var invitations = household.GetProperty("invitaciones").EnumerateArray().ToArray();
        Assert.Single(invitations);
        Assert.True(JsonElement.DeepEquals(pending, invitations[0]), invitations[0].ToString());

        await env.Owner.Fails("DELETE", $"/api/hogar/miembros/{TestApi.UserId}", null, 400, "VALIDATION",
            "No puedes quitarte a ti: el titular no puede salir del hogar todavía.");
        await env.Owner.Data("DELETE", $"/api/hogar/invitaciones/{pending.GetProperty("id").GetString()}");
        await env.Owner.Fails("DELETE", $"/api/hogar/invitaciones/{pending.GetProperty("id").GetString()}", null, 404, "NOT_FOUND",
            "Esa invitación ya no existe.");
        Assert.Empty((await env.Owner.Data("GET", "/api/hogar")).GetProperty("invitaciones").EnumerateArray());
    }

    [Fact]
    public async Task Quitar_un_miembro_corta_su_sesion_al_momento()
    {
        await using var env = await Env.Create();
        await env.Register(env.Guest, await env.Invite("ana@ejemplo.test"), "Ana");
        await env.Guest.Data("GET", "/api/data");
        var ana = (string)(await env.Test.Scalar("SELECT id FROM users WHERE email_key = 'ana@ejemplo.test'"))!;
        await env.Owner.Data("DELETE", $"/api/hogar/miembros/{ana}");
        await env.Guest.Fails("GET", "/api/data", null, 401, "UNAUTHORIZED", "Inicia sesión para ver esta sección.");
        await env.Owner.Fails("DELETE", $"/api/hogar/miembros/{ana}", null, 404, "NOT_FOUND", "Esa persona ya no está en el hogar.");
        // Alguien de otro hogar responde igual que alguien que no existe.
        await new MySqlAccountStore(env.Database).InsertHousehold("otro-hogar", "Otro hogar", "2026-12-17T10:00:00.000Z");
        await TestApi.SeedAccount(env.Database, "otra@ejemplo.test", householdId: "otro-hogar", id: "usuario-otra", name: "Otra");
        await env.Owner.Fails("DELETE", "/api/hogar/miembros/usuario-otra", null, 404, "NOT_FOUND", "Esa persona ya no está en el hogar.");
        Assert.Equal(1L, await env.Test.Scalar("SELECT COUNT(*) FROM users WHERE id = 'usuario-otra'"));
    }

    [Fact]
    public async Task Salir_del_hogar_corta_la_sesion_y_el_titular_no_puede()
    {
        await using var env = await Env.Create();
        await env.Owner.Fails("POST", "/api/hogar/salir", null, 400, "VALIDATION", "El titular no puede salir del hogar todavía.");
        await env.Register(env.Guest, await env.Invite("ana@ejemplo.test"), "Ana");
        using var leave = await env.Guest.Send("POST", "/api/hogar/salir");
        Assert.Equal(200, (int)leave.StatusCode);
        Assert.Equal("cc_sesion=; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0", TestApi.Header(leave, "set-cookie"));
        await env.Guest.Fails("GET", "/api/data", null, 401, "UNAUTHORIZED", "Inicia sesión para ver esta sección.");
        Assert.Equal(0L, await env.Test.Scalar("SELECT COUNT(*) FROM users WHERE email_key = 'ana@ejemplo.test'"));
        await env.Owner.Data("GET", "/api/data");
    }

    [Fact]
    public async Task Quitar_borra_el_espacio_personal()
    {
        await using var env = await Env.Create();
        await env.Register(env.Guest, await env.Invite("ana@ejemplo.test"), "Ana");
        var (ana, personal) = await env.GuestWithPersonalData();

        await env.Owner.Data("DELETE", $"/api/hogar/miembros/{ana}");

        await env.AssertNothingLeftOf(ana, personal);
        Assert.Equal(1L, await env.Test.Scalar("SELECT COUNT(*) FROM movements WHERE household_id = 'hogar-inicial' AND id = 'mov-hogar-ana'"));
    }

    [Fact]
    public async Task Salir_borra_el_espacio_personal()
    {
        await using var env = await Env.Create();
        await env.Register(env.Guest, await env.Invite("ana@ejemplo.test"), "Ana");
        var (ana, personal) = await env.GuestWithPersonalData();

        await env.Guest.Data("POST", "/api/hogar/salir");

        await env.AssertNothingLeftOf(ana, personal);
        Assert.Equal(1L, await env.Test.Scalar("SELECT COUNT(*) FROM movements WHERE household_id = 'hogar-inicial' AND id = 'mov-hogar-ana'"));
    }

    [Fact]
    public async Task Quitar_sin_espacio_personal_funciona_como_antes()
    {
        await using var env = await Env.Create();
        await env.Register(env.Guest, await env.Invite("ana@ejemplo.test"), "Ana");
        var ana = (string)(await env.Test.Scalar("SELECT id FROM users WHERE email_key = 'ana@ejemplo.test'"))!;
        Assert.Null(await env.Test.Scalar("SELECT personal_household_id FROM users WHERE id = ?", ana));
        var households = await env.Test.Scalar("SELECT COUNT(*) FROM households");

        await env.Owner.Data("DELETE", $"/api/hogar/miembros/{ana}");

        Assert.Equal(0L, await env.Test.Scalar("SELECT COUNT(*) FROM users WHERE id = ?", ana));
        Assert.Equal(households, await env.Test.Scalar("SELECT COUNT(*) FROM households"));
        await env.Guest.Fails("GET", "/api/data", null, 401, "UNAUTHORIZED", "Inicia sesión para ver esta sección.");
    }

    [Fact]
    public async Task AdminCommand_invita_al_hogar_inicial_una_sola_vez()
    {
        await using var test = await TestDatabase.Create();
        var mail = Path.Combine(Path.GetTempPath(), $"cuentas-buzon-{Guid.NewGuid():N}");
        try
        {
            var (exit, output) = await RunInvite(test, mail, "titular@ejemplo.test", "--hogar-inicial");
            Assert.True(exit == 0, output);
            Assert.Contains("titular@ejemplo.test", output);
            var file = Assert.Single(Directory.GetFiles(mail));
            // La consola de Windows no escribe en UTF-8: se buscan las partes ASCII del nombre del archivo.
            Assert.Contains(Path.GetFileName(file).Split('-')[0] + "-Invitaci", output);
            Assert.Contains("-a-Cuentas-claras.txt", output);
            var token = InvitationLink().Match(File.ReadAllText(file)).Groups[1].Value;
            Assert.NotEmpty(token);
            Assert.Equal("titular", await test.Scalar("SELECT role FROM account_tokens WHERE household_id = 'hogar-inicial'"));

            // Aceptada la invitación, el hogar inicial ya tiene titular: una segunda vez no.
            var (opened, _) = await test.Open();
            await using (opened)
            {
                await using var api = await TestApi.Start(opened, login: false);
                var me = await api.Data("POST", "/api/auth/registro", new { token, nombre = "Titular", contrasena = TestApi.Password });
                Assert.True(me.GetProperty("hogar").GetProperty("esTitular").GetBoolean());
                Assert.Equal("Mi hogar", me.GetProperty("hogar").GetProperty("nombre").GetString());
            }
            var (second, secondOutput) = await RunInvite(test, mail, "otra@ejemplo.test", "--hogar-inicial");
            Assert.Equal(1, second);
            Assert.Contains("El hogar inicial ya tiene titular.", secondOutput);
            Assert.Single(Directory.GetFiles(mail));

            // Sin la opción, la invitación es a un hogar nuevo.
            var (third, _) = await RunInvite(test, mail, "nueva@ejemplo.test");
            Assert.Equal(0, third);
            Assert.Equal(1L, await test.Scalar("SELECT COUNT(*) FROM account_tokens WHERE email_key = 'nueva@ejemplo.test' AND household_id IS NULL"));
        }
        finally
        {
            if (Directory.Exists(mail)) Directory.Delete(mail, recursive: true);
        }
    }

    [Fact]
    public async Task AdminCommand_no_crea_una_segunda_invitacion_de_titular_mientras_la_primera_esta_pendiente()
    {
        await using var test = await TestDatabase.Create();
        var mail = Path.Combine(Path.GetTempPath(), $"cuentas-buzon-{Guid.NewGuid():N}");
        try
        {
            var (first, firstOutput) = await RunInvite(test, mail, "una@ejemplo.test", "--hogar-inicial");
            Assert.True(first == 0, firstOutput);
            var (second, secondOutput) = await RunInvite(test, mail, "otra@ejemplo.test", "--hogar-inicial");
            Assert.Equal(1, second);
            Assert.Contains("El hogar inicial ya tiene titular.", secondOutput);
            Assert.Single(Directory.GetFiles(mail));
            Assert.Equal(1L, await test.Scalar("SELECT COUNT(*) FROM account_tokens WHERE household_id = 'hogar-inicial' AND role = 'titular'"));
        }
        finally
        {
            if (Directory.Exists(mail)) Directory.Delete(mail, recursive: true);
        }
    }

    [Fact]
    public async Task Dos_invitaciones_de_titular_al_mismo_hogar_dejan_un_solo_titular()
    {
        await using var test = await TestDatabase.Create();
        var clock = new FixedClock();
        var (database, _) = await test.Open(clock);
        await using var _ = database;
        await using var first = await TestApi.Start(database, clock, login: false);
        await using var second = await TestApi.Start(database, clock, login: false);
        // Dos invitaciones de titular al hogar inicial, sin titular todavía (como si se hubieran creado a la vez).
        var tokens = new RandomAccountTokens();
        var issued = new[] { tokens.NewToken(), tokens.NewToken() };
        var accounts = new MySqlAccountStore(database);
        foreach (var (token, email) in issued.Zip(new[] { "una@ejemplo.test", "otra@ejemplo.test" }))
            await accounts.InsertToken(new AccountToken(tokens.Hash(token), "invitacion", email, "hogar-inicial", "titular", clock.Now + 7 * Day, null),
                null, "2026-12-17T10:00:00.000Z");
        var results = await Task.WhenAll(
            first.Call("POST", "/api/auth/registro", new { token = issued[0], nombre = "Una", contrasena = TestApi.Password }, guest: true),
            second.Call("POST", "/api/auth/registro", new { token = issued[1], nombre = "Otra", contrasena = TestApi.Password }, guest: true));
        Assert.Equal([200, 400], results.Select(result => result.Status).Order());
        Assert.Equal(BadInvitation, results.Single(result => result.Status == 400).Body.GetProperty("error").GetProperty("message").GetString());
        Assert.Equal(1L, await test.Scalar("SELECT COUNT(*) FROM users WHERE household_id = 'hogar-inicial' AND role = 'titular'"));
        Assert.Equal(1L, await test.Scalar("SELECT COUNT(*) FROM users"));
    }

    private static async Task<(int Exit, string Output)> RunInvite(TestDatabase test, string mail, params string[] args)
    {
        var start = new ProcessStartInfo("dotnet")
        {
            UseShellExecute = false, CreateNoWindow = true, RedirectStandardError = true, RedirectStandardOutput = true,
        };
        start.ArgumentList.Add(typeof(CuentasClaras.Api.Program).Assembly.Location);
        start.ArgumentList.Add("invitar");
        foreach (var arg in args) start.ArgumentList.Add(arg);
        var variables = test.Variables();
        foreach (var name in new[] { "CUENTAS_CODIGO", "CUENTAS_DB_HOST", "CUENTAS_DB_PORT", "CUENTAS_DB_USER", "CUENTAS_DB_PASSWORD", "CUENTAS_DB_NAME" })
        {
            start.Environment.Remove(name);
            if (variables(name) is { } value) start.Environment[name] = value;
        }
        start.Environment["CUENTAS_BUZON_DIR"] = mail;
        using var process = Process.Start(start)!;
        var output = process.StandardOutput.ReadToEndAsync(TestContext.Current.CancellationToken);
        var error = process.StandardError.ReadToEndAsync(TestContext.Current.CancellationToken);
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(TestContext.Current.CancellationToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(60));
        try
        {
            await process.WaitForExitAsync(timeout.Token);
        }
        finally
        {
            if (!process.HasExited) process.Kill(entireProcessTree: true);
        }
        return (process.ExitCode, await output + await error);
    }

    private static string Instants(long ms) => CuentasClaras.Application.Common.Instants.ToIso(ms);

    [GeneratedRegex("#invitacion/([A-Za-z0-9_-]+)")]
    private static partial Regex InvitationLink();

    [GeneratedRegex("#restablecer/([A-Za-z0-9_-]+)")]
    private static partial Regex ResetLink();

    /// <summary>Una base con la cuenta de ensayo (titular de «Mi hogar») dentro, y otro navegador sin sesión.</summary>
    private sealed class Env : IAsyncDisposable
    {
        public required TestDatabase Test { get; init; }
        public required MySqlDatabase Database { get; init; }
        public required FixedClock Clock { get; init; }
        public required string MailDir { get; init; }
        public required TestApi Owner { get; init; }
        public required TestApi Guest { get; init; }
        private readonly List<TestApi> extra = [];

        public static async Task<Env> Create()
        {
            var test = await TestDatabase.Create();
            var clock = new FixedClock();
            var (database, _) = await test.Open(clock);
            var mail = Path.Combine(Path.GetTempPath(), $"cuentas-buzon-{Guid.NewGuid():N}");
            var settings = Settings(mail);
            var owner = await TestApi.Start(database, clock, settings: settings);
            var guest = await TestApi.Start(database, clock, login: false, settings: settings);
            return new Env { Test = test, Database = database, Clock = clock, MailDir = mail, Owner = owner, Guest = guest };
        }

        private static HostSettings Settings(string mail) => new(Port: 0, MailDir: mail, PublicUrl: "http://casa.ejemplo.test");

        public async Task<TestApi> Host()
        {
            var api = await TestApi.Start(Database, Clock, login: false, settings: Settings(MailDir));
            extra.Add(api);
            return api;
        }

        /// <summary>
        /// Ana (ya registrada en Guest) apunta un gasto en el Hogar y otro, con compra, en Personal. Devuelve su id y el de su hogar personal.
        /// </summary>
        public async Task<(string UserId, string PersonalId)> GuestWithPersonalData()
        {
            await Guest.Data("PUT", "/api/movements/mov-hogar-ana", MovementBody("mov-hogar-ana", "Hogar de Ana"));
            Guest.Space = "personal";
            await Guest.Data("PUT", "/api/movements/mov-personal-ana", MovementBody("mov-personal-ana", "Personal de Ana"));
            await Guest.Data("PUT", "/api/meta/lastBackupAt", new { value = "x" });
            Guest.Space = null;
            var ana = (string)(await Test.Scalar("SELECT id FROM users WHERE email_key = 'ana@ejemplo.test'"))!;
            var personal = (string)(await Test.Scalar("SELECT personal_household_id FROM users WHERE id = ?", ana))!;
            Assert.Equal(1L, await Test.Scalar("SELECT COUNT(*) FROM movements WHERE household_id = ?", personal));
            return (ana, personal);
        }

        private static object MovementBody(string id, string concept) => new
        {
            id, concept, amountCents = 4200, type = "gasto", categoryId = "g-alimentacion-supermercado", status = "realizado",
            paidDate = "2026-12-12", dueDate = (string?)null, notes = "", recurringId = (string?)null, occurrenceDate = (string?)null,
            installmentNumber = (int?)null, createdAt = "2026-12-17T10:00:00.000Z", updatedAt = "2026-12-17T10:00:00.000Z",
        };

        /// <summary>Ni la cuenta, ni sus sesiones, ni el hogar personal ni una sola fila con su id en ninguna tabla.</summary>
        public async Task AssertNothingLeftOf(string userId, string personalId)
        {
            Assert.Equal(0L, await Test.Scalar("SELECT COUNT(*) FROM users WHERE id = ?", userId));
            Assert.Equal(0L, await Test.Scalar("SELECT COUNT(*) FROM sessions WHERE user_id = ?", userId));
            Assert.Equal(0L, await Test.Scalar("SELECT COUNT(*) FROM households WHERE id = ?", personalId));
            var tables = await Test.Query(
                "SELECT TABLE_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND COLUMN_NAME = 'household_id' ORDER BY TABLE_NAME",
                reader => reader.GetString(0));
            Assert.Contains("movements", tables);
            foreach (var table in tables)
                Assert.Equal(0L, await Test.Scalar($"SELECT COUNT(*) FROM `{table}` WHERE household_id = ?", personalId));
        }

        public string[] Mails() => Directory.Exists(MailDir)
            ? [.. Directory.GetFiles(MailDir).OrderBy(path => File.GetCreationTimeUtc(path)).ThenBy(path => path, StringComparer.Ordinal)]
            : [];

        private string LastMailMatching(Regex link)
        {
            var text = File.ReadAllText(Mails()[^1]);
            Assert.Contains("http://casa.ejemplo.test/#", text);
            return link.Match(text).Groups[1].Value;
        }

        /// <summary>El titular invita a su hogar; devuelve el token del enlace del correo.</summary>
        public async Task<string> Invite(string email)
        {
            await Owner.Data("POST", "/api/hogar/invitaciones", new { correo = email }, 201);
            return LastMailMatching(InvitationLink());
        }

        /// <summary>Una invitación a un hogar nuevo, como la del AdminCommand sin --hogar-inicial.</summary>
        public async Task<string> NewHouseholdInvitation(string email)
        {
            var tokens = new RandomAccountTokens();
            var token = tokens.NewToken();
            await new MySqlAccountStore(Database).InsertToken(
                new AccountToken(tokens.Hash(token), "invitacion", email, null, "titular", Clock.Now + 7 * Day, null), null, "2026-12-17T10:00:00.000Z");
            return token;
        }

        public async Task<string> Recover(string email)
        {
            await Guest.Data("POST", "/api/auth/recuperar", new { correo = email });
            return LastMailMatching(ResetLink());
        }

        /// <summary>Acepta la invitación en ese navegador y guarda su cookie; devuelve lo mismo que /me.</summary>
        public async Task<JsonElement> Register(TestApi api, string token, string name, string? householdName = null)
        {
            using var response = await api.Send("POST", "/api/auth/registro", JsonSerializer.Serialize(householdName is null
                ? new { token, nombre = name, contrasena = TestApi.Password } as object
                : new { token, nombre = name, contrasena = TestApi.Password, nombreHogar = householdName }), guest: true);
            var text = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
            Assert.True(200 == (int)response.StatusCode, text);
            api.Cookie = TestApi.Header(response, "set-cookie")!.Split(';')[0];
            return JsonDocument.Parse(text).RootElement.GetProperty("data").Clone();
        }

        public async ValueTask DisposeAsync()
        {
            foreach (var api in extra) await api.DisposeAsync();
            await Guest.DisposeAsync();
            await Owner.DisposeAsync();
            await Database.DisposeAsync();
            await Test.DisposeAsync();
            if (Directory.Exists(MailDir)) Directory.Delete(MailDir, recursive: true);
        }
    }
}
