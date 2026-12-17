using System.Text.Json;
using CuentasClaras.Application.Auth;
using CuentasClaras.Infrastructure.Auth;
using CuentasClaras.Infrastructure.Common.MySql;

namespace CuentasClaras.Tests;

/// <summary>
/// Los adaptadores de las cuentas: el hash de contraseñas de Identity, el buzón de archivos, los tokens y, contra MySQL,
/// los usuarios, las invitaciones y las sesiones.
/// </summary>
public sealed class AccountAdaptersTests
{
    private static CancellationToken Token => TestContext.Current.CancellationToken;
    private const string Now = "2026-12-17T10:00:00.000Z";
    private const long NowMs = 1_797_501_600_000;

    [Fact]
    public void El_hash_de_Identity_verifica_la_contraseña_y_rechaza_otra()
    {
        var hasher = new IdentityPasswordHasher();
        var hash = hasher.Hash("una contraseña larga");
        Assert.NotEqual("una contraseña larga", hash);
        Assert.True(hasher.Verify(hash, "una contraseña larga"));
        Assert.False(hasher.Verify(hash, "una contraseña larg"));
        Assert.False(hasher.Verify(hash, "Una contraseña larga"));
        // Con sal: dos hashes de la misma contraseña son distintos y los dos valen.
        var other = hasher.Hash("una contraseña larga");
        Assert.NotEqual(hash, other);
        Assert.True(hasher.Verify(other, "una contraseña larga"));
        // Un hash que no se entiende no coincide con nada (no lanza).
        Assert.False(hasher.Verify("no-es-un-hash", "una contraseña larga"));
        Assert.False(hasher.Verify("", "una contraseña larga"));
    }

    [Fact]
    public void Una_contraseña_de_11_caracteres_no_vale_y_una_de_12_si()
    {
        var hasher = new IdentityPasswordHasher();
        Assert.Equal(["La contraseña necesita al menos 12 caracteres."], hasher.Validate("12345678901"));
        Assert.Equal(["La contraseña necesita al menos 12 caracteres."], hasher.Validate(""));
        // Sin exigir dígitos, mayúsculas ni símbolos.
        Assert.Empty(hasher.Validate("aaaaaaaaaaaa"));
        Assert.Empty(hasher.Validate(new string('x', 200)));
        Assert.Equal(["La contraseña puede tener como máximo 200 caracteres."], hasher.Validate(new string('x', 201)));
        // Se cuentan caracteres, no unidades UTF-16: once emojis no llegan a 12.
        Assert.NotEmpty(hasher.Validate(string.Concat(Enumerable.Repeat("😀", 11))));
        Assert.Empty(hasher.Validate(string.Concat(Enumerable.Repeat("😀", 12))));
    }

    [Fact]
    public void El_hash_de_ensayo_de_las_e2e_corresponde_a_su_contraseña()
    {
        using var account = JsonDocument.Parse(File.ReadAllText(Path.Combine(RepositoryRoot(), "fixtures", "e2e-cuenta.json")));
        var root = account.RootElement;
        Assert.Equal("prueba@ejemplo.test", root.GetProperty("correo").GetString());
        var password = root.GetProperty("contrasena").GetString()!;
        Assert.Equal("contraseña-de-prueba", password);
        var hasher = new IdentityPasswordHasher();
        Assert.Empty(hasher.Validate(password));
        Assert.True(hasher.Verify(root.GetProperty("hash").GetString()!, password));
    }

    [Fact]
    public async Task El_buzon_escribe_un_archivo_por_correo_con_el_enlace()
    {
        var folder = Path.Combine(Path.GetTempPath(), "cuentas-buzon-" + Guid.NewGuid().ToString("N"));
        try
        {
            var clock = new FixedClock(NowMs);
            var sender = new FileEmailSender(folder, clock);
            const string link = "http://192.168.1.10:5173/#invitacion/abc_-123";
            await sender.Send("ana@x.es", "Invitación a Mi hogar", $"Entra aquí:\n{link}\n", Token);
            // Mismo instante y mismo asunto: otro archivo, no se pisa.
            await sender.Send("bea@x.es", "Invitación a Mi hogar", "Otro", Token);
            var files = Directory.GetFiles(folder).Select(path => Path.GetFileName(path)).Order(StringComparer.Ordinal).ToArray();
            Assert.Equal([$"{NowMs}-Invitación-a-Mi-hogar-2.txt", $"{NowMs}-Invitación-a-Mi-hogar.txt"], files);
            var text = File.ReadAllText(Path.Combine(folder, files[1]));
            Assert.Equal($"Para: ana@x.es\nAsunto: Invitación a Mi hogar\n\nEntra aquí:\n{link}\n", text);
            Assert.StartsWith("Para: bea@x.es\n", File.ReadAllText(Path.Combine(folder, files[0])));
        }
        finally
        {
            if (Directory.Exists(folder)) Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public void Un_token_son_32_bytes_en_base64url_y_se_guarda_su_SHA_256_en_hexadecimal()
    {
        var tokens = new RandomAccountTokens();
        var token = tokens.NewToken();
        Assert.Matches("^[A-Za-z0-9_-]{43}$", token);
        Assert.NotEqual(token, tokens.NewToken());
        Assert.Equal("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", tokens.Hash("abc"));
        Assert.Matches("^[0-9a-f]{64}$", tokens.Hash(token));
    }

    private static AccountUser User(string id, string email, string household = "hogar-inicial", string role = "titular") =>
        new(id, email, email.Trim().ToLowerInvariant(), "Ana", "hash", "sello", true, household, role);

    private static AccountToken Invitation(string hash, string? household = "hogar-inicial", long expiresAt = NowMs + 1000) =>
        new(hash, "invitacion", "bea@x.es", household, "miembro", expiresAt, null);

    private static async Task<(TestDatabase Test, MySqlDatabase Database)> Open()
    {
        var test = await TestDatabase.Create();
        var (database, _) = await test.Open();
        return (test, database);
    }

    [Fact, Trait("Categoria", TestDatabase.Category)]
    public async Task Un_token_usado_no_se_puede_volver_a_bloquear_como_libre()
    {
        var (test, database) = await Open();
        await using var _ = test;
        var store = new MySqlAccountStore(database);
        var unitOfWork = new MySqlUnitOfWork(database);
        var hash = new string('1', 64);
        await store.InsertToken(Invitation(hash), null, Now);
        var free = await unitOfWork.Run(() => store.LockToken(hash), cancellationToken: Token);
        Assert.Equal(Invitation(hash), free);
        Assert.True(await unitOfWork.Run(() => store.MarkTokenUsed(hash, NowMs), cancellationToken: Token));
        var used = await unitOfWork.Run(() => store.LockToken(hash), cancellationToken: Token);
        Assert.Equal(NowMs, used!.UsedAt);
        Assert.False(await store.MarkTokenUsed(hash, NowMs + 1));
        Assert.Equal(NowMs, (await store.LockToken(hash))!.UsedAt);
        Assert.Null(await store.LockToken(new string('9', 64)));
    }

    [Fact, Trait("Categoria", TestDatabase.Category)]
    public async Task Bloquear_un_token_hace_esperar_a_otra_operacion_sobre_el_mismo_hasta_confirmar()
    {
        var (test, database) = await Open();
        await using var _ = test;
        var store = new MySqlAccountStore(database);
        var unitOfWork = new MySqlUnitOfWork(database);
        var hash = new string('1', 64);
        await store.InsertToken(Invitation(hash), null, Now);
        // Otro proceso: su propia base abierta, con su pool y su unidad de trabajo.
        var (other, _) = await test.Open();
        var otherStore = new MySqlAccountStore(other);
        var otherUnitOfWork = new MySqlUnitOfWork(other);
        Task<bool>? second = null;
        await unitOfWork.Run(async () =>
        {
            Assert.Null((await store.LockToken(hash))!.UsedAt);
            second = Task.Run(() => otherUnitOfWork.Run(async () => (await otherStore.LockToken(hash))!.UsedAt is null), Token);
            await Task.Delay(300, Token);
            Assert.False(second.IsCompleted);
            return await store.MarkTokenUsed(hash, NowMs);
        }, cancellationToken: Token);
        // La segunda entra al confirmar la primera y ya lo ve usado: el mismo enlace no vale dos veces.
        Assert.False(await second!);
    }

    [Fact, Trait("Categoria", TestDatabase.Category)]
    public async Task Los_usuarios_se_buscan_por_correo_normalizado_cambian_de_contraseña_y_se_borran_con_sus_sesiones()
    {
        var (test, database) = await Open();
        await using var _ = test;
        var store = new MySqlAccountStore(database);
        var sessions = new MySqlSessionStore(database);
        await store.InsertHousehold("hogar-b", "Casa de Bea", Now);
        var ana = User("u1", "Ana@X.es") with { EmailConfirmed = false };
        await store.InsertUser(ana, Now);
        await store.InsertUser(User("u2", "bea@x.es", "hogar-inicial", "miembro"), "2026-12-17T11:00:00.000Z");
        await store.InsertUser(User("u3", "carla@x.es", "hogar-b"), Now);
        Assert.Equal(ana, await store.FindUserByEmail("ana@x.es"));
        Assert.Null(await store.FindUserByEmail("Ana@X.es"));
        Assert.Equal(ana, await store.GetUser("u1"));
        Assert.Null(await store.GetUser("u9"));
        Assert.Equal(["u1", "u2"], (await store.ListMembers("hogar-inicial")).Select(user => user.Id));
        Assert.Equal(["u3"], (await store.ListMembers("hogar-b")).Select(user => user.Id));

        await store.UpdatePassword("u1", "otro-hash", "otro-sello");
        Assert.Equal(ana with { PasswordHash = "otro-hash", SecurityStamp = "otro-sello" }, await store.GetUser("u1"));

        await sessions.Create(new string('a', 64), "u1", "hogar-inicial", NowMs + 1000);
        await sessions.Create(new string('b', 64), "u2", "hogar-inicial", NowMs + 1000);
        Assert.True(await store.DeleteUser("u1"));
        Assert.False(await store.DeleteUser("u1"));
        Assert.Null(await sessions.Find(new string('a', 64)));
        Assert.NotNull(await sessions.Find(new string('b', 64)));
    }

    [Fact, Trait("Categoria", TestDatabase.Category)]
    public async Task Hogar_personal_se_crea_se_lee_y_se_borra()
    {
        var (test, database) = await Open();
        await using var _ = test;
        var store = new MySqlAccountStore(database);
        await store.InsertUser(User("u1", "ana@x.es"), Now);
        Assert.Null(await store.GetPersonalHousehold("u1"));
        await store.InsertPersonalHousehold("u1", "p1", Now);
        Assert.Equal("p1", await store.GetPersonalHousehold("u1"));
        Assert.Equal([("Personal", "personal")], await test.Query("SELECT name, kind FROM households WHERE id = 'p1'",
            reader => (reader.GetString(0), reader.GetString(1))));
        await Assert.ThrowsAsync<InvalidOperationException>(() => store.InsertPersonalHousehold("u1", "p2", Now));
        Assert.True(await store.DeleteUser("u1"));
        await store.DeleteHousehold("p1");
        Assert.Equal(0L, await test.Scalar("SELECT COUNT(*) FROM households WHERE id = 'p1'"));
    }

    [Fact, Trait("Categoria", TestDatabase.Category)]
    public async Task Las_invitaciones_pendientes_son_las_libres_y_vigentes_de_ese_hogar_y_solo_su_hogar_las_borra()
    {
        var (test, database) = await Open();
        await using var _ = test;
        var store = new MySqlAccountStore(database);
        await store.InsertHousehold("hogar-b", "Casa de Bea", Now);
        await store.InsertUser(User("u1", "ana@x.es"), Now);
        await store.InsertToken(Invitation(new string('1', 64)), "u1", Now);
        await store.InsertToken(Invitation(new string('2', 64), expiresAt: NowMs), "u1", Now);
        await store.InsertToken(Invitation(new string('3', 64)), "u1", Now);
        await store.MarkTokenUsed(new string('3', 64), NowMs);
        await store.InsertToken(Invitation(new string('4', 64), "hogar-b"), null, Now);
        await store.InsertToken(Invitation(new string('5', 64), null), null, Now);
        await store.InsertToken(new AccountToken(new string('6', 64), "recuperacion", "ana@x.es", null, null, NowMs + 1000, null), null, Now);
        await store.InsertToken(Invitation(new string('7', 64)), "u1", "2026-12-17T09:00:00.000Z");

        Assert.Equal([new string('7', 64), new string('1', 64)],
            (await store.ListPendingInvitations("hogar-inicial", NowMs)).Select(token => token.TokenHash));
        Assert.False(await store.DeleteToken(new string('4', 64), "hogar-inicial"));
        Assert.True(await store.DeleteToken(new string('1', 64), "hogar-inicial"));
        Assert.False(await store.DeleteToken(new string('1', 64), "hogar-inicial"));
        Assert.NotNull(await store.LockToken(new string('4', 64)));
    }

    [Fact, Trait("Categoria", TestDatabase.Category)]
    public async Task Pedir_otro_enlace_invalida_los_anteriores_de_ese_correo_y_proposito()
    {
        var (test, database) = await Open();
        await using var _ = test;
        var store = new MySqlAccountStore(database);
        AccountToken Recovery(string hash, string email) => new(hash, "recuperacion", email, null, null, NowMs + 1000, null);
        await store.InsertToken(Recovery(new string('1', 64), "ana@x.es"), null, Now);
        await store.InsertToken(Recovery(new string('2', 64), "bea@x.es"), null, Now);
        await store.InsertToken(Invitation(new string('3', 64)) with { EmailKey = "ana@x.es" }, null, Now);
        await store.RevokeTokens("recuperacion", "ana@x.es", NowMs);
        Assert.Equal(NowMs, (await store.LockToken(new string('1', 64)))!.UsedAt);
        Assert.Null((await store.LockToken(new string('2', 64)))!.UsedAt);
        Assert.Null((await store.LockToken(new string('3', 64)))!.UsedAt);
    }

    [Fact, Trait("Categoria", TestDatabase.Category)]
    public async Task Las_sesiones_se_crean_renuevan_y_borran_por_el_hash_de_su_token()
    {
        var (test, database) = await Open();
        await using var _ = test;
        var store = new MySqlAccountStore(database);
        var sessions = new MySqlSessionStore(database);
        await store.InsertUser(User("u1", "ana@x.es"), Now);
        await store.InsertUser(User("u2", "bea@x.es"), Now);
        string Hash(char c) => new(c, 64);
        await sessions.Create(Hash('a'), "u1", "hogar-inicial", NowMs + 1000);
        await sessions.Create(Hash('b'), "u1", "hogar-inicial", NowMs);
        await sessions.Create(Hash('c'), "u2", "hogar-inicial", NowMs + 1000);
        Assert.Equal(new SessionRow(Hash('a'), "u1", "hogar-inicial", NowMs + 1000), await sessions.Find(Hash('a')));
        Assert.Null(await sessions.Find(Hash('z')));
        await sessions.Renew(Hash('a'), NowMs + 5000);
        Assert.Equal(NowMs + 5000, (await sessions.Find(Hash('a')))!.ExpiresAt);
        await sessions.DeleteExpired(NowMs);
        Assert.Null(await sessions.Find(Hash('b')));
        await sessions.Delete(Hash('c'));
        Assert.Null(await sessions.Find(Hash('c')));
        await sessions.Create(Hash('d'), "u1", "hogar-inicial", NowMs + 1000);
        await sessions.DeleteForUser("u1");
        Assert.Equal(0L, await test.Scalar("SELECT COUNT(*) FROM sessions"));
    }

    [Fact, Trait("Categoria", TestDatabase.Category)]
    public async Task Dentro_de_una_unidad_de_trabajo_el_almacen_usa_su_transaccion()
    {
        var (test, database) = await Open();
        await using var _ = test;
        var store = new MySqlAccountStore(database);
        var unitOfWork = new MySqlUnitOfWork(database);
        await Assert.ThrowsAsync<InvalidOperationException>(() => unitOfWork.Run<int>(async () =>
        {
            await store.InsertHousehold("hogar-b", "Casa de Bea", Now);
            await store.InsertUser(User("u1", "ana@x.es", "hogar-b"), Now);
            throw new InvalidOperationException("fallo a mitad");
        }, cancellationToken: Token));
        Assert.Equal(0L, await test.Scalar("SELECT COUNT(*) FROM users"));
        Assert.Equal(1L, await test.Scalar("SELECT COUNT(*) FROM households"));
    }

    private static string RepositoryRoot()
    {
        for (var directory = new DirectoryInfo(AppContext.BaseDirectory); directory is not null; directory = directory.Parent)
            if (File.Exists(Path.Combine(directory.FullName, "backend", "CuentasClaras.slnx"))) return directory.FullName;
        throw new InvalidOperationException("No se encuentra la solución del repositorio.");
    }
}
