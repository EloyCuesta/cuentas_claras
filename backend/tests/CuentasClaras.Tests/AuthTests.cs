using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using CuentasClaras.Application.Auth;
using CuentasClaras.Application.Common;
using CuentasClaras.Domain.Auth;
using CuentasClaras.Infrastructure.Auth;
using CuentasClaras.Infrastructure.Common;
using CuentasClaras.Infrastructure.Common.MySql;

namespace CuentasClaras.Tests;

/// <summary>
/// Entrar, salir y la sesión con hogar: los casos de uso con sus adaptadores reales (sesiones en una base cuentas_test_*,
/// intentos en memoria) y un reloj controlado, sin esperar minutos.
/// </summary>
[Trait("Categoria", TestDatabase.Category)]
public sealed class AuthTests
{
    private const string Ip = "192.168.1.20";
    private const string Wrong = "contraseña-equivocada";

    [Fact]
    public async Task Login_normaliza_el_correo()
    {
        await using var auth = await AuthFixture.Create();
        var token = await auth.Login.Execute("  Prueba@Ejemplo.TEST ", TestApi.Password, Ip);
        var session = await auth.Check.Execute(token);
        Assert.NotNull(session);
        Assert.Equal(TestApi.Email, session.Email);
        Assert.Equal("prueba@ejemplo.test", AccountEmail.Key(" Prueba@Ejemplo.TEST\t"));
    }

    [Fact]
    public async Task La_contraseña_mal_da_401_y_el_correo_inexistente_el_mismo_401()
    {
        await using var auth = await AuthFixture.Create();
        var wrongPassword = await Assert.ThrowsAsync<AppError>(() => auth.Login.Execute(TestApi.Email, Wrong, Ip));
        var unknownEmail = await Assert.ThrowsAsync<AppError>(() => auth.Login.Execute("nadie@ejemplo.test", TestApi.Password, Ip));
        foreach (var error in new[] { wrongPassword, unknownEmail })
        {
            Assert.Equal("UNAUTHORIZED", error.Code);
            Assert.Equal("El correo o la contraseña no son correctos.", error.Message);
            Assert.Null(error.RetryAfterSeconds);
        }
    }

    [Theory]
    [InlineData("", "contraseña-de-prueba")]
    [InlineData("   ", "contraseña-de-prueba")]
    [InlineData("prueba@ejemplo.test", "")]
    public async Task Sin_correo_o_sin_contraseña_pide_los_dos_y_no_cuenta_como_intento(string email, string password)
    {
        await using var auth = await AuthFixture.Create();
        for (var i = 0; i < 6; i++)
        {
            var error = await Assert.ThrowsAsync<AppError>(() => auth.Login.Execute(email, password, Ip));
            Assert.Equal("VALIDATION", error.Code);
            Assert.Equal("Escribe tu correo y tu contraseña.", error.Message);
        }
        Assert.Null(auth.Attempts.Get(AttemptKeys.Ip(Ip)));
        Assert.NotNull(await auth.Check.Execute(await auth.Login.Execute(TestApi.Email, TestApi.Password, Ip)));
    }

    [Fact]
    public async Task Cinco_fallos_bloquean_15_minutos_por_IP_y_por_correo()
    {
        await using var auth = await AuthFixture.Create();
        await auth.AddUser("ana@ejemplo.test", "usuario-ana");
        for (var i = 0; i < 5; i++) await Fail(auth, TestApi.Email, Ip);

        // La misma IP, aunque acierte: bloqueada.
        await Locked(auth, TestApi.Email, Ip, 900);
        // Otra IP con el mismo correo: bloqueado por el correo.
        await Locked(auth, TestApi.Email, "192.168.1.21", 900);
        // Otra cuenta desde la misma IP: bloqueada por la IP.
        await Locked(auth, "ana@ejemplo.test", Ip, 900);
        // Otra cuenta desde otra IP: entra.
        Assert.NotNull(await auth.Check.Execute(await auth.Login.Execute("ana@ejemplo.test", TestApi.Password, "192.168.1.21")));

        auth.Clock.Advance(900_000);
        Assert.NotNull(await auth.Check.Execute(await auth.Login.Execute(TestApi.Email, TestApi.Password, Ip)));
    }

    [Fact]
    public async Task Restablecer_la_contraseña_cierra_las_demas_sesiones()
    {
        // El caso de uso de restablecer llega en la Tarea 5: aquí, que DeleteForUser corta todas las sesiones de esa cuenta.
        await using var auth = await AuthFixture.Create();
        await auth.AddUser("ana@ejemplo.test", "usuario-ana");
        var phone = await auth.Login.Execute(TestApi.Email, TestApi.Password, Ip);
        var laptop = await auth.Login.Execute(TestApi.Email, TestApi.Password, "192.168.1.21");
        var other = await auth.Login.Execute("ana@ejemplo.test", TestApi.Password, Ip);
        await auth.Sessions.DeleteForUser(TestApi.UserId);
        Assert.Null(await auth.Check.Execute(phone));
        Assert.Null(await auth.Check.Execute(laptop));
        Assert.NotNull(await auth.Check.Execute(other));
    }

    [Fact]
    public async Task La_sesion_dice_quien_eres_y_en_que_hogar()
    {
        await using var auth = await AuthFixture.Create();
        var session = await auth.Check.Execute(await auth.Login.Execute(TestApi.Email, TestApi.Password, Ip));
        Assert.Equal(new SessionInfo(TestApi.UserId, "hogar-inicial", TestApi.Name, TestApi.Email, "Mi hogar", true), session);
        await auth.AddUser("ana@ejemplo.test", "usuario-ana", role: "miembro");
        var member = await auth.Check.Execute(await auth.Login.Execute("ana@ejemplo.test", TestApi.Password, Ip));
        Assert.False(member!.IsTitular);
    }

    [Fact]
    public async Task La_base_solo_guarda_el_SHA_256_de_la_cookie()
    {
        await using var auth = await AuthFixture.Create();
        var token = await auth.Login.Execute(TestApi.Email, TestApi.Password, Ip);
        Assert.Matches("^[0-9a-f]{64}$", token);
        var hash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
        Assert.Equal(1L, await auth.Test.Scalar("SELECT COUNT(*) FROM sessions WHERE token_hash = ? AND user_id = ? AND household_id = 'hogar-inicial'",
            hash, TestApi.UserId));
        Assert.Equal(0L, await auth.Test.Scalar("SELECT COUNT(*) FROM sessions WHERE token_hash = ?", token));
    }

    [Fact]
    public async Task La_sesion_dura_exactamente_12_horas_y_consultarla_no_la_prolonga()
    {
        await using var auth = await AuthFixture.Create();
        var token = await auth.Login.Execute(TestApi.Email, TestApi.Password, Ip);
        Assert.Equal(auth.Clock.NowMs() + 43_200_000, (await auth.Sessions.Find(auth.Hash(token)))!.ExpiresAt);
        auth.Clock.Advance(43_200_000 - 1);
        Assert.NotNull(await auth.Check.Execute(token));
        Assert.Equal(auth.Clock.NowMs() + 1, (await auth.Sessions.Find(auth.Hash(token)))!.ExpiresAt);
        auth.Clock.Advance(1);
        Assert.Null(await auth.Check.Execute(token));
        // Consultar una caducada la borra.
        Assert.Null(await auth.Sessions.Find(auth.Hash(token)));
    }

    [Fact]
    public async Task No_hay_sesion_sin_token_con_uno_inventado_o_de_una_cuenta_borrada_y_reiniciar_no_echa_a_nadie()
    {
        await using var auth = await AuthFixture.Create();
        var token = await auth.Login.Execute(TestApi.Email, TestApi.Password, Ip);
        Assert.Null(await auth.Check.Execute(null));
        Assert.Null(await auth.Check.Execute(""));
        Assert.Null(await auth.Check.Execute(new string('a', 64)));
        // Otra instancia del host (otro Login y otro CheckSession) sobre la misma base ve la sesión: viven en MySQL.
        Assert.NotNull(await new CheckSession(auth.Sessions, auth.Accounts, new RandomAccountTokens(), auth.Clock).Execute(token));
        await auth.Accounts.DeleteUser(TestApi.UserId);
        Assert.Null(await auth.Check.Execute(token));
    }

    [Fact]
    public async Task Cerrar_sesion_es_repetible_y_solo_invalida_ese_token()
    {
        await using var auth = await AuthFixture.Create();
        var first = await auth.Login.Execute(TestApi.Email, TestApi.Password, Ip);
        var second = await auth.Login.Execute(TestApi.Email, TestApi.Password, Ip);
        var logout = new Logout(auth.Sessions, new RandomAccountTokens());
        await logout.Execute(first);
        await logout.Execute(first);
        await logout.Execute(null);
        await logout.Execute("");
        Assert.Null(await auth.Check.Execute(first));
        Assert.NotNull(await auth.Check.Execute(second));
    }

    [Fact]
    public async Task Solo_un_acceso_correcto_sustituye_la_sesion_anterior_y_purga_las_caducadas()
    {
        await using var auth = await AuthFixture.Create();
        var previous = await auth.Login.Execute(TestApi.Email, TestApi.Password, Ip);
        await auth.Sessions.Create(new string('c', 64), TestApi.UserId, "hogar-inicial", auth.Clock.NowMs());
        await Assert.ThrowsAsync<AppError>(() => auth.Login.Execute(TestApi.Email, Wrong, Ip, previous));
        Assert.NotNull(await auth.Check.Execute(previous));
        var current = await auth.Login.Execute(TestApi.Email, TestApi.Password, Ip, previous);
        Assert.NotEqual(previous, current);
        Assert.Null(await auth.Check.Execute(previous));
        Assert.NotNull(await auth.Check.Execute(current));
        Assert.Null(await auth.Sessions.Find(new string('c', 64)));
    }

    [Fact]
    public async Task El_bloqueo_termina_a_los_15_minutos_del_quinto_fallo_y_redondea_Retry_After_hacia_arriba()
    {
        await using var auth = await AuthFixture.Create();
        for (var i = 0; i < 4; i++) await Fail(auth, TestApi.Email, Ip);
        auth.Clock.Advance(60_000);
        await Fail(auth, TestApi.Email, Ip);
        // La ventana del primer fallo puede terminar antes que el bloqueo del quinto.
        auth.Clock.Advance(840_000);
        var minute = await Locked(auth, TestApi.Email, Ip, 60);
        Assert.EndsWith("dentro de 1 min.", minute.Message);
        auth.Clock.Advance(59_999);
        await Locked(auth, TestApi.Email, Ip, 1);
        auth.Clock.Advance(1);
        Assert.NotNull(await auth.Check.Execute(await auth.Login.Execute(TestApi.Email, TestApi.Password, Ip)));
        Assert.Null(auth.Attempts.Get(AttemptKeys.Ip(Ip)));
        Assert.Null(auth.Attempts.Get(AttemptKeys.Email(TestApi.Email)));
    }

    [Fact]
    public async Task Los_fallos_sin_bloqueo_se_olvidan_a_los_15_minutos_del_primero()
    {
        await using var auth = await AuthFixture.Create();
        await Fail(auth, TestApi.Email, Ip);
        auth.Clock.Advance(899_999);
        await Fail(auth, TestApi.Email, Ip);
        Assert.Equal(2, auth.Attempts.Get(AttemptKeys.Ip(Ip))?.Failures);
        Assert.Equal(2, auth.Attempts.Get(AttemptKeys.Email(TestApi.Email))?.Failures);
        auth.Clock.Advance(1);
        for (var i = 0; i < 4; i++) await Fail(auth, TestApi.Email, Ip);
        Assert.Equal(4, auth.Attempts.Get(AttemptKeys.Ip(Ip))?.Failures);
        Assert.NotNull(await auth.Check.Execute(await auth.Login.Execute(TestApi.Email, TestApi.Password, Ip)));
    }

    [Fact]
    public async Task Un_acierto_reinicia_los_fallos_y_el_bloqueo_de_una_IP_no_afecta_a_otra()
    {
        await using var auth = await AuthFixture.Create();
        for (var i = 0; i < 4; i++) await Fail(auth, TestApi.Email, Ip);
        await auth.Login.Execute(TestApi.Email, TestApi.Password, Ip);
        Assert.Null(auth.Attempts.Get(AttemptKeys.Ip(Ip)));
        Assert.Null(auth.Attempts.Get(AttemptKeys.Email(TestApi.Email)));
        // Cinco correos distintos desde la misma IP: bloquean la IP, no la cuenta.
        for (var i = 0; i < 5; i++) await Fail(auth, $"nadie{i}@ejemplo.test", Ip);
        await Locked(auth, TestApi.Email, Ip, 900);
        Assert.NotNull(await auth.Check.Execute(await auth.Login.Execute(TestApi.Email, TestApi.Password, "192.168.1.21")));
        await Locked(auth, TestApi.Email, Ip, 900);
    }

    [Fact]
    public async Task Los_intentos_concurrentes_no_pierden_fallos_ni_admiten_mas_de_cinco_contraseñas_incorrectas()
    {
        await using var auth = await AuthFixture.Create();
        var outcomes = new ConcurrentBag<string>();
        var start = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var tasks = Enumerable.Range(0, 32).Select(_ => Task.Run(async () =>
        {
            await start.Task;
            var error = await Assert.ThrowsAsync<AppError>(() => auth.Login.Execute(TestApi.Email, Wrong, Ip));
            outcomes.Add(error.Code);
        })).ToArray();
        start.SetResult();
        await Task.WhenAll(tasks);
        Assert.Equal(5, outcomes.Count(code => code == "UNAUTHORIZED"));
        Assert.Equal(27, outcomes.Count(code => code == "TOO_MANY_ATTEMPTS"));
        Assert.Equal(5, auth.Attempts.Get(AttemptKeys.Ip(Ip))?.Failures);
    }

    [Fact]
    public void El_almacen_de_intentos_usa_claves_exactas()
    {
        var attempts = new InMemoryAttemptStore();
        attempts.Set("IP", new Attempts(1, 100, null));
        Assert.Null(attempts.Get("ip"));
        Assert.Null(new InMemoryAttemptStore().Get("IP"));
        attempts.Delete("IP");
        attempts.Delete("IP");
        Assert.Null(attempts.Get("IP"));
        // La IP y el correo no comparten espacio de claves.
        Assert.NotEqual(AttemptKeys.Ip("prueba@ejemplo.test"), AttemptKeys.Email("prueba@ejemplo.test"));
    }

    [Fact]
    public void Los_adaptadores_crean_tokens_hexadecimales_y_UUID_distintos_con_reloj_Unix()
    {
        var tokens = new RandomTokenGenerator();
        var ids = new UuidGenerator();
        var generatedTokens = Enumerable.Range(0, 100).Select(_ => tokens.NewToken()).ToArray();
        var generatedIds = Enumerable.Range(0, 100).Select(_ => ids.NewId()).ToArray();
        Assert.Equal(100, generatedTokens.Distinct().Count());
        Assert.Equal(100, generatedIds.Distinct().Count());
        Assert.All(generatedTokens, token => Assert.Matches("^[0-9a-f]{64}$", token));
        Assert.All(generatedIds, id =>
            Assert.Matches("^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$", id));
        var before = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var now = new SystemClock().NowMs();
        Assert.InRange(now, before, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
    }

    [Fact]
    public async Task Un_login_que_verifico_la_contrasena_antigua_no_abre_sesion_si_se_restablece_a_la_vez()
    {
        await using var auth = await AuthFixture.Create();
        // La carrera, con un puerto controlado: justo después de comprobar la contraseña (fuera de la transacción del
        // login), otra petición restablece la contraseña y cierra las sesiones de la cuenta, como ResetPassword.
        var racing = new RacingHasher(new IdentityPasswordHasher(), async () =>
        {
            await auth.Accounts.UpdatePassword(TestApi.UserId, new IdentityPasswordHasher().Hash("otra-contraseña-larga"), "sello-nuevo");
            await auth.Sessions.DeleteForUser(TestApi.UserId);
        });
        var login = new Login(auth.Accounts, auth.Sessions, racing, new RandomTokenGenerator(), new RandomAccountTokens(), auth.Attempts,
            auth.Clock, new MySqlUnitOfWork(auth.Database));
        var error = await Assert.ThrowsAsync<AppError>(() => login.Execute(TestApi.Email, TestApi.Password, "10.0.0.9"));
        Assert.Equal("UNAUTHORIZED", error.Code);
        Assert.Equal("El correo o la contraseña no son correctos.", error.Message);
        Assert.Equal(0L, await auth.Test.Scalar("SELECT COUNT(*) FROM sessions WHERE user_id = ?", TestApi.UserId));
        // Sin la carrera, la contraseña nueva entra.
        Assert.NotNull(await auth.Check.Execute(await auth.Login.Execute(TestApi.Email, "otra-contraseña-larga", "10.0.0.9")));
    }

    [Fact]
    public async Task Dos_recuperaciones_a_la_vez_dejan_un_solo_enlace_valido()
    {
        await using var auth = await AuthFixture.Create();
        var mail = Path.Combine(Path.GetTempPath(), $"cuentas-buzon-{Guid.NewGuid():N}");
        try
        {
            // La carrera, con un puerto controlado: la primera petición, después de revocar los enlaces anteriores y antes de
            // crear el suyo, espera a que la segunda también haya revocado (o 2 s, si la segunda espera su turno en MySQL).
            // Sin el bloqueo de la cuenta, las dos revocan antes de que exista ningún enlace y quedan dos válidos.
            var store = new MeetAtRevoke(auth.Accounts);
            var reset = new RequestPasswordReset(store, new RandomAccountTokens(), new FileEmailSender(mail, auth.Clock), new InMemoryAttemptStore(),
                auth.Clock, new MySqlUnitOfWork(auth.Database), "http://casa.ejemplo.test");
            await Task.WhenAll(Task.Run(() => reset.Execute(TestApi.Email, "10.0.0.1"), TestContext.Current.CancellationToken),
                Task.Run(() => reset.Execute(TestApi.Email, "10.0.0.2"), TestContext.Current.CancellationToken));
            Assert.Equal(1L, await auth.Test.Scalar(
                "SELECT COUNT(*) FROM account_tokens WHERE purpose = 'recuperacion' AND used_at IS NULL AND email_key = ?", TestApi.Email));
            Assert.Equal(2L, await auth.Test.Scalar("SELECT COUNT(*) FROM account_tokens WHERE purpose = 'recuperacion'"));
        }
        finally
        {
            if (Directory.Exists(mail)) Directory.Delete(mail, recursive: true);
        }
    }

    [Fact]
    public async Task Recuperar_bloquea_la_cuenta_antes_de_leer_nada()
    {
        await using var auth = await AuthFixture.Create();
        var mail = Path.Combine(Path.GetTempPath(), $"cuentas-buzon-{Guid.NewGuid():N}");
        try
        {
            var reset = new RequestPasswordReset(auth.Accounts, new RandomAccountTokens(), new FileEmailSender(mail, auth.Clock),
                new InMemoryAttemptStore(), auth.Clock, new MySqlUnitOfWork(auth.Database), "http://casa.ejemplo.test");
            // Otra operación tiene la cuenta bloqueada (como un login o un restablecimiento en curso): la petición espera.
            var other = await auth.Test.Connect();
            var transaction = await other.BeginTransactionAsync(TestContext.Current.CancellationToken);
            await MySqlCommands.Query(other, transaction, "SELECT id FROM users WHERE id = ? FOR UPDATE", [TestApi.UserId],
                reader => reader.GetString(0), TestContext.Current.CancellationToken);
            var request = Task.Run(() => reset.Execute(TestApi.Email, "10.0.0.1"), TestContext.Current.CancellationToken);
            await Task.Delay(500, TestContext.Current.CancellationToken);
            Assert.False(request.IsCompleted);
            Assert.Equal(0L, await auth.Test.Scalar("SELECT COUNT(*) FROM account_tokens WHERE purpose = 'recuperacion'"));
            await transaction.CommitAsync(TestContext.Current.CancellationToken);
            await request;
            Assert.Equal(1L, await auth.Test.Scalar("SELECT COUNT(*) FROM account_tokens WHERE purpose = 'recuperacion' AND used_at IS NULL"));
        }
        finally
        {
            if (Directory.Exists(mail)) Directory.Delete(mail, recursive: true);
        }
    }

    [Fact]
    public async Task Restablecer_mientras_se_pide_otro_enlace_bloquea_en_el_mismo_orden_y_no_se_interbloquea()
    {
        await using var auth = await AuthFixture.Create();
        var tokens = new RandomAccountTokens();
        var link = tokens.NewToken();
        await auth.Accounts.InsertToken(new AccountToken(tokens.Hash(link), "recuperacion", TestApi.Email, null, null,
            auth.Clock.NowMs() + 60 * 60 * 1000, null), null, "2026-12-17T10:00:00.000Z");
        var reset = new ResetPassword(auth.Accounts, auth.Sessions, new IdentityPasswordHasher(), tokens, new UuidGenerator(), auth.Clock,
            new MySqlUnitOfWork(auth.Database));

        // Otra conexión hace lo que RequestPasswordReset: la cuenta primero.
        var other = await auth.Test.Connect();
        var request = await other.BeginTransactionAsync(TestContext.Current.CancellationToken);
        await MySqlCommands.Query(other, request, "SELECT id FROM users WHERE email_key = ? FOR UPDATE", [TestApi.Email],
            reader => reader.GetString(0), TestContext.Current.CancellationToken);
        var using_ = Task.Run(() => reset.Execute(link, "otra-contraseña-larga"), TestContext.Current.CancellationToken);
        await Task.Delay(500, TestContext.Current.CancellationToken);
        Assert.False(using_.IsCompleted);
        // Mientras espera la cuenta, el restablecimiento no tiene el token: si lo tuviera, la revocación de abajo cerraría
        // un ciclo (interbloqueo).
        await AssertFree(auth, "SELECT token_hash FROM account_tokens WHERE token_hash = ? FOR UPDATE NOWAIT", tokens.Hash(link));
        await MySqlCommands.Execute(other, request,
            "UPDATE account_tokens SET used_at = ? WHERE purpose = 'recuperacion' AND email_key = ? AND used_at IS NULL",
            [auth.Clock.NowMs(), TestApi.Email], TestContext.Current.CancellationToken);
        await request.CommitAsync(TestContext.Current.CancellationToken);
        // El enlace quedó revocado por la petición nueva: el mismo 400 de siempre, sin cambiar la contraseña.
        var error = await Assert.ThrowsAsync<AppError>(() => using_);
        Assert.Equal(("VALIDATION", ResetPassword.Invalid), (error.Code, error.Message));
        await auth.Login.Execute(TestApi.Email, TestApi.Password, "10.0.0.1");
    }

    [Fact]
    public async Task Aceptar_una_invitacion_toma_el_hogar_antes_que_el_token()
    {
        await using var auth = await AuthFixture.Create();
        var tokens = new RandomAccountTokens();
        var invitation = tokens.NewToken();
        await auth.Accounts.InsertToken(new AccountToken(tokens.Hash(invitation), "invitacion", "nueva@ejemplo.test", "hogar-inicial", "miembro",
            auth.Clock.NowMs() + 60 * 60 * 1000, null), null, "2026-12-17T10:00:00.000Z");
        var accept = new AcceptInvitation(auth.Accounts, auth.Sessions, new IdentityPasswordHasher(), tokens, new RandomTokenGenerator(),
            new NoSeed(), new UuidGenerator(), auth.Clock, new MySqlUnitOfWork(auth.Database));

        // Otra conexión tiene el hogar (como quitar a un miembro o npm run invitar): la aceptación espera sin tener el token.
        var other = await auth.Test.Connect();
        var holder = await other.BeginTransactionAsync(TestContext.Current.CancellationToken);
        await MySqlCommands.Query(other, holder, "SELECT id FROM households WHERE id = 'hogar-inicial' FOR UPDATE", [],
            reader => reader.GetString(0), TestContext.Current.CancellationToken);
        var accepting = Task.Run(() => accept.Execute(invitation, "Nueva", TestApi.Password, null), TestContext.Current.CancellationToken);
        await Task.Delay(500, TestContext.Current.CancellationToken);
        Assert.False(accepting.IsCompleted);
        await AssertFree(auth, "SELECT token_hash FROM account_tokens WHERE token_hash = ? FOR UPDATE NOWAIT", tokens.Hash(invitation));
        await holder.CommitAsync(TestContext.Current.CancellationToken);
        Assert.NotNull(await auth.Check.Execute(await accepting));
    }

    [Fact]
    public async Task OpenSpace_crea_un_solo_hogar_personal_con_peticiones_simultaneas()
    {
        await using var auth = await AuthFixture.Create();
        var open = new OpenSpace(auth.Accounts, new CuentasClaras.Api.Composition.HouseholdCategorySeed(auth.Database), new UuidGenerator(),
            auth.Clock, new MySqlUnitOfWork(auth.Database));
        var session = new SessionInfo(TestApi.UserId, "hogar-inicial", TestApi.Name, TestApi.Email, "Mi hogar", true);

        var targets = await Task.WhenAll(Enumerable.Range(0, 10).Select(_ => Task.Run(() => open.Execute(session, "personal"),
            TestContext.Current.CancellationToken)));

        var personal = targets[0].HouseholdId;
        Assert.NotEqual("hogar-inicial", personal);
        Assert.All(targets, target => Assert.Equal(new SpaceTarget(personal, "personal", "hogar-inicial"), target));
        Assert.Equal(personal, await auth.Accounts.GetPersonalHousehold(TestApi.UserId));
        Assert.Equal(1L, await auth.Test.Scalar("SELECT COUNT(*) FROM households WHERE kind = 'personal'"));
        Assert.Equal(27L, await auth.Test.Scalar("SELECT COUNT(*) FROM categories WHERE household_id = ?", personal));
        // El hogar, sin escribir nada más: el compartido de la sesión y, al lado, el personal que ya existe.
        Assert.Equal(new SpaceTarget("hogar-inicial", "hogar", personal), await open.Execute(session, "hogar"));
        Assert.Equal(1L, await auth.Test.Scalar("SELECT COUNT(*) FROM households WHERE kind = 'personal'"));
    }

    [Fact]
    public async Task OpenSpace_en_el_hogar_tambien_crea_el_personal_si_aun_no_existe()
    {
        await using var auth = await AuthFixture.Create();
        var open = new OpenSpace(auth.Accounts, new CuentasClaras.Api.Composition.HouseholdCategorySeed(auth.Database), new UuidGenerator(),
            auth.Clock, new MySqlUnitOfWork(auth.Database));
        var session = new SessionInfo(TestApi.UserId, "hogar-inicial", TestApi.Name, TestApi.Email, "Mi hogar", true);

        var target = await open.Execute(session, "hogar");

        Assert.Equal("hogar-inicial", target.HouseholdId);
        Assert.Equal("hogar", target.Space);
        Assert.NotNull(target.OtherHouseholdId);
        Assert.Equal(target.OtherHouseholdId, await auth.Accounts.GetPersonalHousehold(TestApi.UserId));
        Assert.Equal(27L, await auth.Test.Scalar("SELECT COUNT(*) FROM categories WHERE household_id = ?", target.OtherHouseholdId));
    }

    [Fact]
    public async Task Quitar_a_alguien_cuyo_espacio_personal_se_crea_entre_la_lectura_y_el_bloqueo_lo_borra_igual()
    {
        await using var auth = await AuthFixture.Create();
        await auth.AddUser("ana@ejemplo.test", "ana", role: "miembro");
        var owner = new SessionInfo(TestApi.UserId, "hogar-inicial", TestApi.Name, TestApi.Email, "Mi hogar", true);
        var store = RacingPersonal(auth, "ana");

        await new RemoveMember(store, new CuentasClaras.Api.Composition.HouseholdDataEraser(auth.Database), new MySqlUnitOfWork(auth.Database))
            .Execute(owner, "ana");

        await AssertAccountAndPersonalGone(auth, store);
    }

    [Fact]
    public async Task Salir_con_el_espacio_personal_creado_entre_la_lectura_y_el_bloqueo_lo_borra_igual()
    {
        await using var auth = await AuthFixture.Create();
        await auth.AddUser("ana@ejemplo.test", "ana", role: "miembro");
        var ana = new SessionInfo("ana", "hogar-inicial", "Ana", "ana@ejemplo.test", "Mi hogar", false);
        var store = RacingPersonal(auth, "ana");

        await new LeaveHousehold(store, new CuentasClaras.Api.Composition.HouseholdDataEraser(auth.Database), new MySqlUnitOfWork(auth.Database))
            .Execute(ana);

        await AssertAccountAndPersonalGone(auth, store);
    }

    /// <summary>
    /// Un almacén cuya primera lectura del hogar personal de esa cuenta dice «no tiene» y, justo después (antes del bloqueo),
    /// otra petición se lo crea con datos: la relectura ya bloqueada lo ve distinto y la operación repite.
    /// </summary>
    private static PersonalCreatedAfterFirstRead RacingPersonal(AuthFixture auth, string userId) => new(auth.Accounts, userId, async () =>
    {
        var session = new SessionInfo(userId, "hogar-inicial", "Ana", "ana@ejemplo.test", "Mi hogar", false);
        var target = await new OpenSpace(auth.Accounts, new CuentasClaras.Api.Composition.HouseholdCategorySeed(auth.Database),
            new UuidGenerator(), auth.Clock, new MySqlUnitOfWork(auth.Database)).Execute(session, "personal");
        using var scope = HouseholdScope.Enter(target.HouseholdId);
        await new CuentasClaras.Infrastructure.Finance.MySqlFinanceStore(auth.Database).SetMeta("lastBackupAt", "privado");
        return target.HouseholdId;
    });

    private static async Task AssertAccountAndPersonalGone(AuthFixture auth, PersonalCreatedAfterFirstRead store)
    {
        Assert.NotNull(store.CreatedPersonal);
        Assert.Equal(0L, await auth.Test.Scalar("SELECT COUNT(*) FROM users WHERE id = 'ana'"));
        Assert.Equal(0L, await auth.Test.Scalar("SELECT COUNT(*) FROM households WHERE id = ?", store.CreatedPersonal));
        Assert.Equal(0L, await auth.Test.Scalar("SELECT COUNT(*) FROM categories WHERE household_id = ?", store.CreatedPersonal));
        Assert.Equal(0L, await auth.Test.Scalar("SELECT COUNT(*) FROM meta WHERE household_id = ?", store.CreatedPersonal));
        Assert.Equal(1L, await auth.Test.Scalar("SELECT COUNT(*) FROM households WHERE id = 'hogar-inicial'"));
    }

    /// <summary>El almacén real, salvo que la primera lectura del personal de esa cuenta da null y luego ocurre <c>create</c>.</summary>
    private sealed class PersonalCreatedAfterFirstRead(IAccountStore inner, string userId, Func<Task<string>> create) : IAccountStore
    {
        private int reads;
        public string? CreatedPersonal { get; private set; }

        public async Task<string?> GetPersonalHousehold(string id)
        {
            if (id != userId || Interlocked.Increment(ref reads) != 1) return await inner.GetPersonalHousehold(id);
            var before = await inner.GetPersonalHousehold(id);
            Assert.Null(before);
            CreatedPersonal = await create();
            return null;
        }

        public Task<AccountUser?> FindUserByEmail(string emailKey) => inner.FindUserByEmail(emailKey);
        public Task<AccountUser?> GetUser(string id) => inner.GetUser(id);
        public Task<AccountUser?> LockUser(string id) => inner.LockUser(id);
        public Task<AccountUser?> LockUserByEmail(string emailKey) => inner.LockUserByEmail(emailKey);
        public Task<bool> LockHousehold(string id) => inner.LockHousehold(id);
        public Task<string?> GetHouseholdName(string id) => inner.GetHouseholdName(id);
        public Task InsertHousehold(string id, string name, string createdAt) => inner.InsertHousehold(id, name, createdAt);
        public Task InsertUser(AccountUser user, string createdAt) => inner.InsertUser(user, createdAt);
        public Task InsertPersonalHousehold(string id, string householdId, string createdAt) => inner.InsertPersonalHousehold(id, householdId, createdAt);
        public Task DeleteHousehold(string id) => inner.DeleteHousehold(id);
        public Task UpdatePassword(string id, string passwordHash, string newSecurityStamp) => inner.UpdatePassword(id, passwordHash, newSecurityStamp);
        public Task<IReadOnlyList<AccountUser>> ListMembers(string householdId) => inner.ListMembers(householdId);
        public Task<bool> DeleteUser(string id) => inner.DeleteUser(id);
        public Task InsertToken(AccountToken token, string? createdBy, string createdAt) => inner.InsertToken(token, createdBy, createdAt);
        public Task<AccountToken?> GetToken(string tokenHash) => inner.GetToken(tokenHash);
        public Task<AccountToken?> LockToken(string tokenHash) => inner.LockToken(tokenHash);
        public Task<bool> MarkTokenUsed(string tokenHash, long nowMs) => inner.MarkTokenUsed(tokenHash, nowMs);
        public Task RevokeTokens(string purpose, string emailKey, long nowMs) => inner.RevokeTokens(purpose, emailKey, nowMs);
        public Task<IReadOnlyList<AccountToken>> ListPendingInvitations(string householdId, long nowMs) => inner.ListPendingInvitations(householdId, nowMs);
        public Task<bool> DeleteToken(string tokenHash, string householdId) => inner.DeleteToken(tokenHash, householdId);
    }

    /// <summary>Esa fila no la tiene bloqueada nadie: una tercera conexión la bloquea al momento (NOWAIT) y la suelta.</summary>
    private static async Task AssertFree(AuthFixture auth, string sql, string key)
    {
        var third = await auth.Test.Connect();
        var transaction = await third.BeginTransactionAsync(TestContext.Current.CancellationToken);
        var rows = await MySqlCommands.Query(third, transaction, sql, [key], reader => reader.GetString(0), TestContext.Current.CancellationToken);
        Assert.Single(rows);
        await transaction.RollbackAsync(TestContext.Current.CancellationToken);
    }

    private sealed class NoSeed : IHouseholdSeed
    {
        public Task Seed(string householdId, string now) => throw new InvalidOperationException("Esta prueba no crea hogares.");
    }

    /// <summary>El almacén real, salvo que, tras RevokeTokens, la primera llamada espera a que la segunda también revoque.</summary>
    private sealed class MeetAtRevoke(IAccountStore inner) : IAccountStore
    {
        private readonly TaskCompletionSource second = new(TaskCreationOptions.RunContinuationsAsynchronously);
        private int calls;

        public async Task RevokeTokens(string purpose, string emailKey, long nowMs)
        {
            await inner.RevokeTokens(purpose, emailKey, nowMs);
            if (Interlocked.Increment(ref calls) == 1) await Task.WhenAny(second.Task, Task.Delay(2000, TestContext.Current.CancellationToken));
            else second.TrySetResult();
        }

        public Task<AccountUser?> FindUserByEmail(string emailKey) => inner.FindUserByEmail(emailKey);
        public Task<AccountUser?> GetUser(string id) => inner.GetUser(id);
        public Task<AccountUser?> LockUser(string id) => inner.LockUser(id);
        public Task<AccountUser?> LockUserByEmail(string emailKey) => inner.LockUserByEmail(emailKey);
        public Task<bool> LockHousehold(string id) => inner.LockHousehold(id);
        public Task<string?> GetHouseholdName(string id) => inner.GetHouseholdName(id);
        public Task InsertHousehold(string id, string name, string createdAt) => inner.InsertHousehold(id, name, createdAt);
        public Task InsertUser(AccountUser user, string createdAt) => inner.InsertUser(user, createdAt);
        public Task<string?> GetPersonalHousehold(string userId) => inner.GetPersonalHousehold(userId);
        public Task InsertPersonalHousehold(string userId, string householdId, string createdAt) => inner.InsertPersonalHousehold(userId, householdId, createdAt);
        public Task DeleteHousehold(string id) => inner.DeleteHousehold(id);
        public Task UpdatePassword(string userId, string passwordHash, string newSecurityStamp) => inner.UpdatePassword(userId, passwordHash, newSecurityStamp);
        public Task<IReadOnlyList<AccountUser>> ListMembers(string householdId) => inner.ListMembers(householdId);
        public Task<bool> DeleteUser(string id) => inner.DeleteUser(id);
        public Task InsertToken(AccountToken token, string? createdBy, string createdAt) => inner.InsertToken(token, createdBy, createdAt);
        public Task<AccountToken?> GetToken(string tokenHash) => inner.GetToken(tokenHash);
        public Task<AccountToken?> LockToken(string tokenHash) => inner.LockToken(tokenHash);
        public Task<bool> MarkTokenUsed(string tokenHash, long nowMs) => inner.MarkTokenUsed(tokenHash, nowMs);
        public Task<IReadOnlyList<AccountToken>> ListPendingInvitations(string householdId, long nowMs) => inner.ListPendingInvitations(householdId, nowMs);
        public Task<bool> DeleteToken(string tokenHash, string householdId) => inner.DeleteToken(tokenHash, householdId);
    }

    /// <summary>El hash de verdad, con algo que ocurre justo después de comprobar la contraseña (una sola vez).</summary>
    private sealed class RacingHasher(IPasswordHasher inner, Func<Task> afterVerify) : IPasswordHasher
    {
        private Func<Task>? pending = afterVerify;

        public string Hash(string password) => inner.Hash(password);

        public bool Verify(string hash, string password)
        {
            var result = inner.Verify(hash, password);
            var run = Interlocked.Exchange(ref pending, null);
            run?.Invoke().GetAwaiter().GetResult();
            return result;
        }

        public IReadOnlyList<string> Validate(string password) => inner.Validate(password);
    }

    private static async Task Fail(AuthFixture auth, string email, string ip) =>
        Assert.Equal("UNAUTHORIZED", (await Assert.ThrowsAsync<AppError>(() => auth.Login.Execute(email, Wrong, ip))).Code);

    private static async Task<AppError> Locked(AuthFixture auth, string email, string ip, int retryAfter)
    {
        var error = await Assert.ThrowsAsync<AppError>(() => auth.Login.Execute(email, TestApi.Password, ip));
        Assert.Equal("TOO_MANY_ATTEMPTS", error.Code);
        Assert.Equal(retryAfter, error.RetryAfterSeconds);
        Assert.Equal($"Demasiados intentos fallidos. Vuelve a intentarlo dentro de {AccessPolicy.MinutesLeft(retryAfter * 1000L)} min.", error.Message);
        return error;
    }

    /// <summary>Una base de pruebas con la cuenta de ensayo en el hogar inicial y los casos de uso como los compone el host.</summary>
    private sealed class AuthFixture : IAsyncDisposable
    {
        public required TestDatabase Test { get; init; }
        public required MySqlDatabase Database { get; init; }
        public ControlledClock Clock { get; } = new();
        public InMemoryAttemptStore Attempts { get; } = new();
        public required MySqlSessionStore Sessions { get; init; }
        public required MySqlAccountStore Accounts { get; init; }
        public Login Login { get; private set; } = null!;
        public CheckSession Check { get; private set; } = null!;

        public static async Task<AuthFixture> Create()
        {
            var test = await TestDatabase.Create();
            var (database, _) = await test.Open();
            var fixture = new AuthFixture
            {
                Test = test, Database = database, Sessions = new MySqlSessionStore(database), Accounts = new MySqlAccountStore(database),
            };
            var hashes = new RandomAccountTokens();
            fixture.Login = new Login(fixture.Accounts, fixture.Sessions, new IdentityPasswordHasher(), new RandomTokenGenerator(), hashes,
                fixture.Attempts, fixture.Clock, new MySqlUnitOfWork(database));
            fixture.Check = new CheckSession(fixture.Sessions, fixture.Accounts, hashes, fixture.Clock);
            await TestApi.SeedAccount(database);
            return fixture;
        }

        public Task AddUser(string email, string id, string role = "titular") =>
            TestApi.SeedAccount(Database, email, id: id, role: role, name: "Ana");

        public string Hash(string token) => new RandomAccountTokens().Hash(token);

        public async ValueTask DisposeAsync()
        {
            await Database.DisposeAsync();
            await Test.DisposeAsync();
        }
    }

    private sealed class ControlledClock : IClock
    {
        private long now = 1_793_606_400_000;
        public long NowMs() => Interlocked.Read(ref now);
        public string Today() => Instants.ToIso(NowMs())[..10];
        public void Advance(long milliseconds) => Interlocked.Add(ref now, milliseconds);
    }
}
