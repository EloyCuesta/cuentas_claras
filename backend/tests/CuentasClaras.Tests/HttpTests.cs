using System.Diagnostics;
using System.Globalization;
using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using CuentasClaras.Api.Auth;
using CuentasClaras.Api.Composition;
using CuentasClaras.Application.Common;
using CuentasClaras.Application.Health;
using Microsoft.AspNetCore.Builder;

namespace CuentasClaras.Tests;

/// <summary>
/// Contratos sobre Kestrel real, puertos libres y datos sintéticos. Sin base de datos, salvo las de la categoría MySql: entrar
/// necesita las cuentas y las sesiones, que viven en MySQL (bases cuentas_test_*).
/// </summary>
public sealed class HttpTests
{
    private const string InvalidJson = "El cuerpo de la petición no es JSON válido.";
    private const string TooLarge = "Los datos enviados son demasiado grandes.";
    private const string MissingBody = "Falta el cuerpo de la petición en JSON.";
    private const string MissingCredentials = "Escribe tu correo y tu contraseña.";
    private const string SignInFirst = "Inicia sesión para ver esta sección.";

    [Fact, Trait("Categoria", TestDatabase.Category)]
    public async Task Reproduce_los_cuatro_escenarios_y_24_peticiones_del_corpus_auth_sin_regenerar_expectativas()
    {
        using var fixture = JsonDocument.Parse(await File.ReadAllTextAsync(
            Path.Combine(AppContext.BaseDirectory, "Fixtures", "http-auth.json"), TestContext.Current.CancellationToken));
        Assert.Equal("cuentas-claras-http-v1", fixture.RootElement.GetProperty("format").GetString());
        var count = 0;
        foreach (var scenario in fixture.RootElement.GetProperty("scenarios").EnumerateArray())
        {
            var setup = scenario.GetProperty("setup");
            var clock = new HttpClock(DateTimeOffset.Parse(setup.GetProperty("now").GetString()!,
                CultureInfo.InvariantCulture).ToUnixTimeMilliseconds());
            await using var database = await TestDatabase.Create();
            var (opened, _) = await database.Open(clock);
            await TestApi.SeedAccount(opened);
            await using var api = await TestApi.Start(opened, clock, login: false);
            string? cookie = null;
            foreach (var step in scenario.GetProperty("steps").EnumerateArray())
            {
                if (step.TryGetProperty("advanceMs", out var advance)) clock.Now += advance.GetInt64();
                var request = step.GetProperty("request");
                using var message = new HttpRequestMessage(new HttpMethod(request.GetProperty("method").GetString()!),
                    request.GetProperty("path").GetString());
                if (request.TryGetProperty("body", out var body)) message.Content = JsonContent(body.GetRawText());
                if (cookie is not null) message.Headers.Add("Cookie", cookie);
                using var response = await api.Client.SendAsync(message, TestContext.Current.CancellationToken);
                var expected = step.GetProperty("expected");
                Assert.Equal(expected.GetProperty("status").GetInt32(), (int)response.StatusCode);
                using var actual = JsonDocument.Parse(await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
                Assert.True(JsonElement.DeepEquals(expected.GetProperty("body"), actual.RootElement),
                    $"{scenario.GetProperty("name")}: {step.GetProperty("name")}: {actual.RootElement}");
                foreach (var header in expected.GetProperty("headers").EnumerateObject())
                {
                    var value = Header(response, header.Name);
                    if (header.Name == "set-cookie" && value is not null)
                    {
                        cookie = value.Split(';')[0];
                        value = Regex.Replace(value, "cc_sesion=[a-f0-9]{64};", "cc_sesion=<token>;");
                    }
                    Assert.Equal(header.Value.ValueKind == JsonValueKind.Null ? null : header.Value.GetString(), value);
                }
                count++;
            }
        }
        Assert.Equal(4, fixture.RootElement.GetProperty("scenarios").GetArrayLength());
        Assert.Equal(24, count);
    }

    [Theory]
    [InlineData("{")]
    [InlineData("null")]
    [InlineData("123")]
    [InlineData("{\"codigo\":\"x\",}")]
    public async Task Json_invalido_se_rechaza_antes_del_acceso_y_siempre_lleva_no_store(string body)
    {
        await using var api = await RunningApi.Start();
        using var response = await api.Client.PostAsync("/api/data", JsonContent(body), TestContext.Current.CancellationToken);
        await AssertError(response, 400, "VALIDATION", InvalidJson);
    }

    [Theory, Trait("Categoria", TestDatabase.Category)]
    [InlineData("{}", MissingCredentials)]
    // Como readBody de Express: un array es JSON válido, pero no el objeto que se espera.
    [InlineData("[]", MissingBody)]
    [InlineData("{\"correo\":42,\"contrasena\":\"contraseña-de-prueba\"}", MissingCredentials)]
    [InlineData("{\"correo\":\"prueba@ejemplo.test\",\"contrasena\":\"\"}", MissingCredentials)]
    [InlineData("{\"correo\":\"   \",\"contrasena\":\"contraseña-de-prueba\"}", MissingCredentials)]
    // El contrato del código ya no vale: pide el correo y la contraseña.
    [InlineData("{\"codigo\":\"codigo-de-prueba\"}", MissingCredentials)]
    public async Task Cuerpo_sin_correo_y_contraseña_validos_no_cuenta_como_intento(string body, string message)
    {
        await using var database = await TestDatabase.Create();
        var (opened, _) = await database.Open();
        await using var api = await TestApi.Start(opened, login: false);
        for (var i = 0; i < 6; i++)
        {
            using var invalid = await api.Client.PostAsync("/api/auth/login", JsonContent(body), TestContext.Current.CancellationToken);
            await AssertError(invalid, 400, "VALIDATION", message);
        }
        await TestApi.SeedAccount(opened);
        await api.SignInAs(TestApi.Email, TestApi.Password);
    }

    [Theory]
    [InlineData("/api/auth/login", 20, 400)]
    [InlineData("/api/compras/leer", 30, 401)]
    public async Task Limites_de_bytes_exactos_y_un_byte_mas_tambien_en_cuerpos_comprimidos(
        string path, int mib, int acceptedStatus)
    {
        await using var api = await RunningApi.Start();
        foreach (var compressed in new[] { false, true })
        {
            using var accepted = await api.Client.PostAsync(path, SizedJson(mib * 1024 * 1024, compressed), TestContext.Current.CancellationToken);
            Assert.Equal(acceptedStatus, (int)accepted.StatusCode);
            Assert.Equal("no-store", Header(accepted, "cache-control"));
            using var rejected = await api.Client.PostAsync(path, SizedJson(mib * 1024 * 1024 + 1, compressed), TestContext.Current.CancellationToken);
            await AssertError(rejected, 413, "VALIDATION", TooLarge);
        }
    }

    [Fact]
    public async Task Una_ruta_financiera_sin_sesion_da_401_Inicia_sesion()
    {
        // Sin base de datos: sin cookie, el router responde 401 sin consultar nada.
        await using var api = await RunningApi.Start();
        var routes = new[] { "GET /api/data", "PUT /api/data", "POST /api/import", "PUT /api/movements/m1",
            "DELETE /api/movements/m1", "PUT /api/categories/c1", "DELETE /api/categories/c1",
            "PUT /api/recurring/r1", "DELETE /api/recurring/r1", "POST /api/occurrences/generate",
            "GET /api/meta/lastBackupAt", "PUT /api/meta/lastBackupAt", "POST /api/test/reset" };
        foreach (var route in routes)
        {
            var parts = route.Split(' ');
            using var message = new HttpRequestMessage(new HttpMethod(parts[0]), parts[1]);
            using var response = await api.Client.SendAsync(message, TestContext.Current.CancellationToken);
            await AssertError(response, 401, "UNAUTHORIZED", SignInFirst);
        }
    }

    [Fact, Trait("Categoria", TestDatabase.Category)]
    public async Task Con_sesion_no_hay_ruta_de_reinicio_y_una_ruta_desconocida_da_404()
    {
        await using var database = await TestDatabase.Create();
        var (opened, _) = await database.Open();
        await using var api = await TestApi.Start(opened);
        api.Client.DefaultRequestHeaders.Add("Cookie", api.Cookie);
        using var reset = await api.Client.PostAsync("/api/test/reset", null, TestContext.Current.CancellationToken);
        await AssertError(reset, 404, "NOT_FOUND", "No existe POST /api/test/reset.");
        using var unknown = await api.Client.GetAsync("/api/no-existe?origen=ensayo", TestContext.Current.CancellationToken);
        await AssertError(unknown, 404, "NOT_FOUND", "No existe GET /api/no-existe?origen=ensayo.");
    }

    [Fact, Trait("Categoria", TestDatabase.Category)]
    public async Task Las_rutas_de_la_despensa_ya_no_existen()
    {
        // Sin sesión, una ruta desconocida pide sesión antes de decir que no existe.
        await using var database = await TestDatabase.Create();
        var (opened, _) = await database.Open();
        await using var api = await TestApi.Start(opened);
        using var products = await api.Client.GetAsync("/api/despensa/productos", TestContext.Current.CancellationToken);
        await AssertError(products, 401, "UNAUTHORIZED", SignInFirst);
        using var read = await api.Client.PostAsync("/api/despensa/tickets/leer",
            JsonContent(JsonSerializer.Serialize(new { texto = "LIDL" })), TestContext.Current.CancellationToken);
        await AssertError(read, 401, "UNAUTHORIZED", SignInFirst);
        api.Client.DefaultRequestHeaders.Add("Cookie", api.Cookie);
        using var known = await api.Client.GetAsync("/api/despensa/productos", TestContext.Current.CancellationToken);
        await AssertError(known, 404, "NOT_FOUND", "No existe GET /api/despensa/productos.");
    }

    [Fact, Trait("Categoria", TestDatabase.Category)]
    public async Task Login_renueva_la_sesion_y_reiniciar_no_la_pierde()
    {
        await using var database = await TestDatabase.Create();
        var (opened, _) = await database.Open();
        string latestCookie;
        await using (var api = await TestApi.Start(opened))
        {
            var firstCookie = api.Cookie!;
            // Entrar con la cookie anterior la sustituye.
            using var again = await api.Send("POST", "/api/auth/login",
                JsonSerializer.Serialize(new { correo = TestApi.Email, contrasena = TestApi.Password }));
            Assert.Equal(HttpStatusCode.OK, again.StatusCode);
            latestCookie = Header(again, "set-cookie")!.Split(';')[0];
            Assert.NotEqual(firstCookie, latestCookie);
            api.Cookie = firstCookie;
            Assert.Equal("invitado", (await api.Data("GET", "/api/auth/me")).GetProperty("rol").GetString());
        }
        // Las sesiones viven en MySQL: otro host sobre la misma base sigue viendo la última.
        await using var restarted = await TestApi.Start(opened, login: false);
        restarted.Cookie = latestCookie;
        Assert.Equal("miembro", (await restarted.Data("GET", "/api/auth/me")).GetProperty("rol").GetString());
    }

    [Fact, Trait("Categoria", TestDatabase.Category)]
    public async Task Me_devuelve_usuario_y_hogar()
    {
        await using var database = await TestDatabase.Create();
        var (opened, _) = await database.Open();
        await using var api = await TestApi.Start(opened);
        var me = await api.Data("GET", "/api/auth/me");
        var expected = JsonSerializer.SerializeToElement(new
        {
            rol = "miembro", usuario = new { nombre = TestApi.Name, correo = TestApi.Email }, hogar = new { nombre = "Mi hogar", esTitular = true },
        });
        Assert.True(JsonElement.DeepEquals(expected, me), me.ToString());
        // Un miembro que no es titular.
        await TestApi.SeedAccount(opened, "ana@ejemplo.test", id: "usuario-ana", role: "miembro", name: "Ana");
        await api.SignInAs("ana@ejemplo.test", TestApi.Password);
        var member = await api.Data("GET", "/api/auth/me");
        Assert.Equal("Ana", member.GetProperty("usuario").GetProperty("nombre").GetString());
        Assert.False(member.GetProperty("hogar").GetProperty("esTitular").GetBoolean());
        // HEAD conserva las cabeceras sin cuerpo.
        using var head = await api.Send("HEAD", "/api/auth/me");
        Assert.Equal(200, (int)head.StatusCode);
    }

    [Fact, Trait("Categoria", TestDatabase.Category)]
    public async Task Tras_logout_la_cookie_vieja_da_401()
    {
        await using var database = await TestDatabase.Create();
        var (opened, _) = await database.Open();
        await using var api = await TestApi.Start(opened);
        var old = api.Cookie;
        await api.Data("GET", "/api/data");
        await api.Data("POST", "/api/auth/logout");
        // Quien guardó la cookie la sigue enviando: la sesión ya no existe en la base.
        api.Cookie = old;
        await api.Fails("GET", "/api/data", null, 401, "UNAUTHORIZED", SignInFirst);
        Assert.Equal("invitado", (await api.Data("GET", "/api/auth/me")).GetProperty("rol").GetString());
        Assert.Equal(0L, await database.Scalar("SELECT COUNT(*) FROM sessions"));
    }

    [Fact, Trait("Categoria", TestDatabase.Category)]
    public async Task La_cookie_lleva_Secure_solo_con_CUENTAS_COOKIE_SECURE()
    {
        Assert.False(HostSettings.FromEnvironment(_ => null).CookieSecure);
        Assert.False(HostSettings.FromEnvironment(name => name == "CUENTAS_COOKIE_SECURE" ? "0" : null).CookieSecure);
        Assert.True(HostSettings.FromEnvironment(name => name == "CUENTAS_COOKIE_SECURE" ? "1" : null).CookieSecure);
        Assert.Equal("CUENTAS_COOKIE_SECURE solo puede ser 1 (la cookie solo viaja por HTTPS) o 0.",
            Assert.Throws<ArgumentException>(() => HostSettings.FromEnvironment(name => name == "CUENTAS_COOKIE_SECURE" ? "true" : null)).Message);

        await using var database = await TestDatabase.Create();
        var (opened, _) = await database.Open();
        await TestApi.SeedAccount(opened);
        foreach (var secure in new[] { false, true })
        {
            await using var api = await TestApi.Start(opened, login: false, settings: new HostSettings(Port: 0, CookieSecure: secure));
            using var login = await api.Send("POST", "/api/auth/login",
                JsonSerializer.Serialize(new { correo = TestApi.Email, contrasena = TestApi.Password }));
            var suffix = secure ? "; Secure" : "";
            Assert.Matches($"^cc_sesion=[0-9a-f]{{64}}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=43200{suffix}$", Header(login, "set-cookie")!);
            api.Cookie = Header(login, "set-cookie")!.Split(';')[0];
            using var logout = await api.Send("POST", "/api/auth/logout");
            Assert.Equal($"cc_sesion=; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0{suffix}", Header(logout, "set-cookie"));
        }
    }

    [Fact]
    public void La_configuracion_lee_el_buzon_y_la_url_publica()
    {
        var defaults = HostSettings.FromEnvironment(_ => null);
        Assert.Equal(".buzon", defaults.MailDir);
        Assert.Equal("http://localhost:5173", defaults.PublicUrl);
        var custom = HostSettings.FromEnvironment(name => name switch
        {
            "CUENTAS_BUZON_DIR" => "D:/correo", "CUENTAS_URL_PUBLICA" => "https://casa.ejemplo.test/", _ => null,
        });
        Assert.Equal("D:/correo", custom.MailDir);
        Assert.Equal("https://casa.ejemplo.test", custom.PublicUrl);
        foreach (var url in new[] { "casa.ejemplo.test", "ftp://casa.ejemplo.test", "/relativa" })
            Assert.Equal("CUENTAS_URL_PUBLICA debe ser una dirección completa que empiece por http:// o https://.",
                Assert.Throws<ArgumentException>(() => HostSettings.FromEnvironment(name => name == "CUENTAS_URL_PUBLICA" ? url : null)).Message);
    }

    [Fact, Trait("Categoria", TestDatabase.Category)]
    public async Task Proxy_local_no_permite_esquivar_el_bloqueo_inventando_saltos_anteriores()
    {
        await using var database = await TestDatabase.Create();
        var (opened, _) = await database.Open();
        await TestApi.SeedAccount(opened);
        await using var api = await TestApi.Start(opened, login: false);
        // Cinco correos distintos: el bloqueo que se prueba es el de la IP, no el de la cuenta.
        for (var i = 0; i < 5; i++)
        {
            using var request = LoginRequest($"nadie{i}@ejemplo.test", "contraseña-equivocada", $"203.0.113.{i + 1}, 192.0.2.10");
            using var response = await api.Client.SendAsync(request, TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        }
        using var blockedRequest = LoginRequest(TestApi.Email, TestApi.Password, "198.51.100.7, 192.0.2.10");
        using var blocked = await api.Client.SendAsync(blockedRequest, TestContext.Current.CancellationToken);
        Assert.Equal(429, (int)blocked.StatusCode);
        Assert.Equal("900", Header(blocked, "retry-after"));
        using var otherRequest = LoginRequest(TestApi.Email, TestApi.Password, "192.0.2.11");
        using var other = await api.Client.SendAsync(otherRequest, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, other.StatusCode);
    }

    [Theory]
    [InlineData("192.0.2.10", "203.0.113.1", "192.0.2.10")]
    [InlineData("::ffff:192.0.2.10", "203.0.113.1", "::ffff:192.0.2.10")]
    [InlineData("127.0.0.1", "203.0.113.1, 192.0.2.10", "192.0.2.10")]
    [InlineData("::1", "192.0.2.10, 127.0.0.1", "192.0.2.10")]
    public void Solo_loopback_puede_actuar_como_proxy(string remote, string forwarded, string expected) =>
        Assert.Equal(expected, ClientIp.Resolve(IPAddress.Parse(remote), forwarded));

    [Fact]
    public async Task Salud_consulta_el_puerto_y_un_fallo_no_filtra_detalles()
    {
        var storage = new StorageProbe();
        await using var api = await RunningApi.Start(storage: storage);
        using var healthy = await api.Client.GetAsync("/api/health", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, healthy.StatusCode);
        Assert.Equal("{\"ok\":true,\"data\":{\"status\":\"ok\",\"schemaVersion\":5}}",
            await healthy.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.Equal(1, storage.Checks);
        storage.Fail = true;
        using var failure = await api.Client.GetAsync("/api/health", TestContext.Current.CancellationToken);
        await AssertError(failure, 500, "INTERNAL",
            "Error interno del servidor. Revisa la consola donde se ejecuta npm run dev.");
        Assert.Equal(2, storage.Checks);
        await using var unconfigured = await RunningApi.Start();
        using var absent = await unconfigured.Client.GetAsync("/api/health", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.InternalServerError, absent.StatusCode);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("codigo-que-ya-no-se-usa")]
    public async Task Arranca_sin_CUENTAS_CODIGO(string? code)
    {
        var start = new ProcessStartInfo("dotnet")
        {
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardError = true, RedirectStandardOutput = true,
        };
        start.ArgumentList.Add(typeof(CuentasClaras.Api.Program).Assembly.Location);
        // Sin CUENTAS_DB_*: el host no abre ninguna base (con las heredadas abriría la suya, por defecto cuentas_claras).
        foreach (var name in new[] { "CUENTAS_CODIGO", "CUENTAS_DB_HOST", "CUENTAS_DB_PORT", "CUENTAS_DB_USER", "CUENTAS_DB_PASSWORD", "CUENTAS_DB_NAME" })
            start.Environment.Remove(name);
        if (code is not null) start.Environment["CUENTAS_CODIGO"] = code;
        start.Environment["CUENTAS_HOST"] = "127.0.0.1";
        start.Environment["CUENTAS_PORT"] = "0";
        using var process = Process.Start(start)!;
        var output = new StringBuilder();
        var listening = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        process.OutputDataReceived += (_, line) =>
        {
            if (line.Data is null) return;
            lock (output) output.AppendLine(line.Data);
            if (line.Data.Contains("Now listening", StringComparison.Ordinal)) listening.TrySetResult();
        };
        process.BeginOutputReadLine();
        var errors = process.StandardError.ReadToEndAsync(TestContext.Current.CancellationToken);
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(TestContext.Current.CancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(20));
            await listening.Task.WaitAsync(timeout.Token);
            string text;
            lock (output) text = output.ToString();
            // El aviso es ASCII: en Windows la consola no escribe en UTF-8.
            const string warning = "[api] CUENTAS_CODIGO ya no se usa: el acceso es con cuentas de usuario.";
            if (code is null) Assert.DoesNotContain(warning, text);
            else Assert.Contains(warning, text);
            Assert.DoesNotContain(code ?? "codigo-que-ya-no-se-usa", text);
        }
        finally
        {
            if (!process.HasExited) process.Kill(entireProcessTree: true);
            await process.WaitForExitAsync(CancellationToken.None);
        }
        Assert.DoesNotContain("CUENTAS_CODIGO", await errors);
    }

    private static HttpRequestMessage LoginRequest(string email, string password, string forwarded)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login")
        {
            Content = JsonContent(JsonSerializer.Serialize(new { correo = email, contrasena = password })),
        };
        request.Headers.Add("X-Forwarded-For", forwarded);
        return request;
    }

    private static StringContent JsonContent(string value) => new(value, Encoding.UTF8, "application/json");

    private static HttpContent SizedJson(int bytes, bool compressed)
    {
        var data = Encoding.UTF8.GetBytes("{\"padding\":\"" + new string('x', bytes - 14) + "\"}");
        Assert.Equal(bytes, data.Length);
        if (compressed)
        {
            using var buffer = new MemoryStream();
            using (var gzip = new GZipStream(buffer, CompressionLevel.Fastest, leaveOpen: true)) gzip.Write(data);
            data = buffer.ToArray();
        }
        var content = new ByteArrayContent(data);
        content.Headers.ContentType = new MediaTypeHeaderValue("application/json");
        if (compressed) content.Headers.ContentEncoding.Add("gzip");
        return content;
    }

    private static string? Header(HttpResponseMessage response, string name) =>
        response.Headers.TryGetValues(name, out var values) || response.Content.Headers.TryGetValues(name, out values)
            ? string.Join(", ", values) : null;

    private static async Task AssertError(HttpResponseMessage response, int status, string code, string message)
    {
        Assert.Equal(status, (int)response.StatusCode);
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        var expected = JsonSerializer.SerializeToElement(new { ok = false, error = new { code, message } });
        Assert.True(JsonElement.DeepEquals(expected, body.RootElement), body.RootElement.GetRawText());
        Assert.Equal("no-store", Header(response, "cache-control"));
        Assert.Equal("application/json; charset=utf-8", Header(response, "content-type"));
        Assert.Null(response.Headers.Location);
    }

    private sealed class HttpClock(long now) : IClock
    {
        public long Now { get; set; } = now;
        public long NowMs() => Now;
        public string Today() => Instants.ToIso(Now)[..10];
    }

    private sealed class StorageProbe : IStorageHealth
    {
        public int Checks { get; private set; }
        public bool Fail { get; set; }
        public Task<int> Check(CancellationToken cancellationToken)
        {
            Checks++;
            if (Fail) throw new InvalidOperationException("detalle privado sintético");
            return Task.FromResult(5);
        }
    }

    private sealed class RunningApi(WebApplication app, HttpClient client) : IAsyncDisposable
    {
        public HttpClient Client { get; } = client;

        public static async Task<RunningApi> Start(IClock? clock = null, IStorageHealth? storage = null)
        {
            var app = ApiHost.Create(new HostSettings(Port: 0), clock, storage,
                ["--Logging:LogLevel:Default=Critical"]);
            try
            {
                await app.StartAsync(TestContext.Current.CancellationToken);
                var client = new HttpClient(new HttpClientHandler { UseCookies = false, AllowAutoRedirect = false })
                {
                    BaseAddress = new Uri(app.Urls.Single()), Timeout = TimeSpan.FromSeconds(30),
                };
                return new RunningApi(app, client);
            }
            catch
            {
                await app.DisposeAsync();
                throw;
            }
        }

        public async ValueTask DisposeAsync()
        {
            Client.Dispose();
            await app.StopAsync(TestContext.Current.CancellationToken);
            await app.DisposeAsync();
        }
    }
}
