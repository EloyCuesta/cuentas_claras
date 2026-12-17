using System.Globalization;
using System.Text.Json;
using CuentasClaras.Api.Composition;
using CuentasClaras.Domain.Finance;
using CuentasClaras.Infrastructure.Auth;
using CuentasClaras.Infrastructure.Common.MySql;

namespace CuentasClaras.Tests;

/// <summary>
/// Aislamiento entre hogares sobre Kestrel y MySQL reales (bases cuentas_test_*): dos hogares sintéticos, A (el inicial,
/// con la cuenta de ensayo) y B, con datos en las ocho tablas de Finance, cuentas, una invitación y sesiones, y con ids
/// repetidos a propósito (cat-propia, mov-1, rec-1). Cada ruta tiene una sonda: la petición de A que apunta a lo de B.
/// Los textos de B llevan «ZETA» y los de A, «ALFA», para buscarlos en las respuestas.
/// </summary>
[Trait("Categoria", TestDatabase.Category)]
public sealed class IsolationHttpTests
{
    private const string Now = "2026-12-17T10:00:00.000Z";
    private const string HouseholdB = "hogar-zeta";
    private const string MemberB = "miembro-b";
    private const string Horizon = "2027-01-31";
    private const string Unauthorized = "Inicia sesión para ver esta sección.";

    /// <summary>Las tablas con household_id: las ocho de Finance y las de las cuentas.</summary>
    private static readonly string[] HouseholdTables =
    [
        "categories", "recurring_rules", "recurring_excluded_dates", "movements", "meta", "purchases", "purchase_lines",
        "purchase_adjustments", "users", "account_tokens", "sessions",
    ];

    /// <summary>
    /// Una sonda: la petición de A a una ruta, apuntando a lo de B. Con <see cref="Twin"/>, la misma petición con un id que
    /// no existe en ningún hogar: las dos tienen que responder exactamente igual.
    /// </summary>
    private sealed record Probe(string Method, string Pattern, string Path, object? Body = null, string? Twin = null, object? TwinBody = null);

    /// <summary>Lo que solo se sabe con los datos sembrados: el gasto de la compra de B y el id de su invitación.</summary>
    private sealed record IdsOfB(string Purchase, string Invitation);

    /// <summary>
    /// Las sondas, en orden: primero las que comparan con un id inexistente (antes de que A cree esos ids), después las
    /// que crean o cambian en A con ids de B, y al final las públicas. Cerrar sesión se prueba aparte (Tras_logout…).
    /// </summary>
    private static Probe[] Probes(IdsOfB b) =>
    [
        new("GET", "/api/data", "/api/data"),
        new("GET", "/api/meta/:key", "/api/meta/lastBackupAt"),
        new("GET", "/api/summary/month", "/api/summary/month?year=2026&month=12&hoy=2026-12-17"),
        new("GET", "/api/summary/year", "/api/summary/year?year=2026&hoy=2026-12-17"),
        new("GET", "/api/hogar", "/api/hogar"),
        new("GET", "/api/auth/me", "/api/auth/me"),
        new("GET", "/api/health", "/api/health"),
        new("POST", "/api/compras/leer", "/api/compras/leer", new { texto = "LIDL\nEUR\nPAN ENSAYO 1,00 A\nTOTAL 1,00\nFECHA: 31/10/26", hoy = "2026-11-01" }),
        new("DELETE", "/api/movements/:id", "/api/movements/mov-b", Twin: "/api/movements/no-existe"),
        new("POST", "/api/movements/:id/space", "/api/movements/mov-b/space", new { espacio = "personal", categoriaId = "g-alimentacion" },
            Twin: "/api/movements/no-existe/space"),
        new("DELETE", "/api/categories/:id", "/api/categories/cat-b", Twin: "/api/categories/no-existe"),
        new("DELETE", "/api/recurring/:id", "/api/recurring/rec-b", Twin: "/api/recurring/no-existe"),
        new("PUT", "/api/compras/:id", $"/api/compras/{b.Purchase}", new { importId = "lectura-b", revision = 0, detail = Detail("ALFA") },
            Twin: "/api/compras/no-existe"),
        new("POST", "/api/compras/alias", "/api/compras/alias", Alias(b.Purchase), Twin: "/api/compras/alias", TwinBody: Alias("no-existe")),
        new("POST", "/api/compras", "/api/compras", Ticket("sonda-a", 'c', "ALFA", movementId: "mov-b"), Twin: "/api/compras",
            TwinBody: Ticket("sonda-a", 'c', "ALFA", movementId: "no-existe")),
        new("DELETE", "/api/hogar/invitaciones/:id", $"/api/hogar/invitaciones/{b.Invitation}", Twin: "/api/hogar/invitaciones/000000000000"),
        new("DELETE", "/api/hogar/miembros/:id", $"/api/hogar/miembros/{MemberB}", Twin: "/api/hogar/miembros/no-existe"),
        new("PUT", "/api/movements/:id", "/api/movements/mov-1", Movement("mov-1", "ALFA cambiado", "cat-propia")),
        new("PUT", "/api/movements/:id", "/api/movements/mov-b", Movement("mov-b", "ALFA con id de B", "cat-propia")),
        new("PUT", "/api/categories/:id", "/api/categories/cat-b", CategoryBody("cat-b", "ALFA con id de B", 101)),
        new("PUT", "/api/recurring/:id", "/api/recurring/rec-1", new { rule = Rule("rec-1", "ALFA regla cambiada"), horizon = Horizon, markPaidBefore = (string?)null }),
        new("PUT", "/api/recurring/:id", "/api/recurring/rec-b", new { rule = Rule("rec-b", "ALFA con id de B"), horizon = Horizon, markPaidBefore = (string?)null }),
        new("POST", "/api/occurrences/generate", "/api/occurrences/generate", new { horizon = Horizon }),
        new("PUT", "/api/meta/:key", "/api/meta/lastBackupAt", new { value = "otra copia ALFA" }),
        // El ticket de B (misma huella y misma lectura) se registra en A.
        new("POST", "/api/compras", "/api/compras", Ticket("lectura-b", 'b', "ALFA")),
        new("PUT", "/api/data", "/api/data", Backup("ALFA", "a")),
        new("POST", "/api/import", "/api/import", new { data = Backup("ALFA", "a"), lastBackupAt = (string?)null }),
        new("POST", "/api/hogar/invitaciones", "/api/hogar/invitaciones", new { correo = "nueva-alfa@ejemplo.test" }),
        new("POST", "/api/hogar/salir", "/api/hogar/salir"),
        new("POST", "/api/auth/invitacion", "/api/auth/invitacion", new { token = "inventada" }),
        new("POST", "/api/auth/registro", "/api/auth/registro", new { token = "inventada", nombre = "ALFA", contrasena = TestApi.Password }),
        new("POST", "/api/auth/recuperar", "/api/auth/recuperar", new { correo = "nadie@ejemplo.test" }),
        new("POST", "/api/auth/restablecer", "/api/auth/restablecer", new { token = "inventado", contrasena = TestApi.Password }),
        new("POST", "/api/auth/login", "/api/auth/login", new { correo = TestApi.Email, contrasena = TestApi.Password }),
    ];

    /// <summary>Rutas sin sonda en la tabla, con el motivo: tienen su propia prueba aquí.</summary>
    private static readonly (string Method, string Pattern)[] CoveredApart = [("POST", "/api/auth/logout")];

    [Fact]
    public void Todas_las_rutas_del_inventario_tienen_sonda()
    {
        var probes = Probes(new IdsOfB("compra", "000000000000"));
        var inventory = ApiHost.HostRoutes.Concat(ApiHost.ModuleRoutes().Registered.Select(route => (route.Method, route.Pattern)))
            .Select(route => $"{route.Method} {route.Pattern}").Order(StringComparer.Ordinal).ToArray();
        var covered = probes.Select(probe => (probe.Method, probe.Pattern)).Concat(CoveredApart)
            .Select(route => $"{route.Method} {route.Pattern}").Distinct().Order(StringComparer.Ordinal).ToArray();
        Assert.Equal(inventory, covered);
        // Y cada sonda va de verdad a su ruta.
        foreach (var probe in probes)
        {
            Assert.True(Matches(probe.Path, probe.Pattern), $"{probe.Path} no es {probe.Pattern}");
            if (probe.Twin is not null) Assert.True(Matches(probe.Twin, probe.Pattern), $"{probe.Twin} no es {probe.Pattern}");
        }
    }

    [Fact]
    public async Task A_no_lista_ve_descarga_ni_cambia_nada_de_B()
    {
        await using var env = await Env.Create();
        var b = await env.SeedB();
        await env.SeedA();
        var marksOfA = 0;
        foreach (var probe in Probes(b))
        {
            var before = await env.SnapshotB();
            var (status, body) = await env.A.Call(probe.Method, probe.Path, probe.Body);
            var label = $"{probe.Method} {probe.Path}: {status} {body}";
            Assert.True(status < 500, label);
            Assert.DoesNotContain("zeta", body.GetRawText(), StringComparison.OrdinalIgnoreCase);
            Assert.Equal(before, await env.SnapshotB());
            if (body.GetRawText().Contains("ALFA", StringComparison.Ordinal)) marksOfA++;
            if (probe.Twin is null) continue;
            var twin = await env.A.Call(probe.Method, probe.Twin, probe.TwinBody ?? probe.Body);
            Assert.True(status == twin.Status && JsonElement.DeepEquals(body, twin.Body), $"{label} ≠ {twin.Status} {twin.Body}");
        }
        // Las sondas leen lo de A: lo suyo sí aparece.
        Assert.True(marksOfA > 0);

        // Los ids repetidos se cambiaron en A, no en B.
        // (La restauración de A, la última sonda que escribe finanzas, dejó su mov-1 como en su copia.)
        Assert.Equal("ALFA uno", await env.Test.Scalar("SELECT concept FROM movements WHERE household_id = 'hogar-inicial' AND id = 'mov-1'"));
        Assert.Equal("ZETA uno", await env.Test.Scalar("SELECT concept FROM movements WHERE household_id = ? AND id = 'mov-1'", HouseholdB));
        Assert.Equal(1L, await env.Test.Scalar("SELECT COUNT(*) FROM users WHERE id = ?", MemberB));
        Assert.Equal(1L, await env.Test.Scalar("SELECT COUNT(*) FROM account_tokens WHERE household_id = ? AND used_at IS NULL", HouseholdB));
        // Y B sigue viendo lo suyo.
        var dataOfB = (await env.B.Data("GET", "/api/data")).GetRawText();
        Assert.Contains("ZETA uno", dataOfB);
        Assert.DoesNotContain("ALFA", dataOfB);
    }

    [Fact]
    public async Task Un_ticket_con_la_huella_de_B_se_registra_en_A_sin_409()
    {
        await using var env = await Env.Create();
        await env.SeedB();
        var before = await env.SnapshotB();
        var confirmed = await env.A.Data("POST", "/api/compras", Ticket("lectura-b", 'b', "ALFA"));
        Assert.DoesNotContain("zeta", confirmed.GetRawText(), StringComparison.OrdinalIgnoreCase);
        Assert.Equal(1L, await env.Test.Scalar(
            "SELECT COUNT(*) FROM purchases WHERE household_id = 'hogar-inicial' AND source_fingerprint = ?", new string('b', 64)));
        Assert.Equal(before, await env.SnapshotB());
        // Dentro de A, el mismo ticket con otros datos sigue chocando: la regla vale por hogar.
        var changed = Ticket("lectura-b", 'b', "ALFA");
        changed["amountCents"] = 9999L;
        Assert.Equal(409, (await env.A.Call("POST", "/api/compras", changed)).Status);
    }

    [Fact]
    public async Task Importar_en_A_vacio_funciona_aunque_B_tenga_datos()
    {
        await using var env = await Env.Create();
        await env.SeedB();
        var before = await env.SnapshotB();
        var (status, body) = await env.A.Call("POST", "/api/import", new { data = Backup("ALFA", "a"), lastBackupAt = "2026-12-01T10:00:00.000Z" });
        Assert.True(201 == status, body.ToString());
        Assert.Equal(before, await env.SnapshotB());
        Assert.Contains("ALFA uno", (await env.A.Data("GET", "/api/data")).GetRawText());
        // Y B, con datos, sigue sin poder importar.
        await env.B.Fails("POST", "/api/import", new { data = Backup("ZETA", "b") }, 409, "CONFLICT",
            "La base de datos ya tiene datos, así que no se han importado los del navegador.");
    }

    [Fact]
    public async Task Restaurar_en_A_no_toca_B()
    {
        await using var env = await Env.Create();
        await env.SeedB();
        await env.SeedA();
        var before = await env.SnapshotB();
        await env.A.Data("PUT", "/api/data", new { categories = Defaults(), movements = Array.Empty<object>(), recurring = Array.Empty<object>() });
        Assert.Equal(before, await env.SnapshotB());
        var dataOfA = await env.A.Data("GET", "/api/data");
        Assert.Empty(dataOfA.GetProperty("movements").EnumerateArray());
        Assert.Empty(dataOfA.GetProperty("recurring").EnumerateArray());
        Assert.Equal(0L, await env.Test.Scalar("SELECT COUNT(*) FROM purchases WHERE household_id = 'hogar-inicial'"));
        Assert.True(Convert.ToInt64(await env.Test.Scalar("SELECT COUNT(*) FROM purchase_lines WHERE household_id = ?", HouseholdB)) > 0);
    }

    [Fact]
    public async Task GET_hogar_de_A_no_muestra_miembros_ni_invitaciones_de_B()
    {
        await using var env = await Env.Create();
        await env.SeedB();
        await env.SeedA();
        var household = await env.A.Data("GET", "/api/hogar");
        Assert.Equal("Mi hogar", household.GetProperty("nombre").GetString());
        Assert.Equal([TestApi.Email, "miembro-alfa@ejemplo.test"],
            household.GetProperty("miembros").EnumerateArray().Select(member => member.GetProperty("correo").GetString()));
        Assert.Equal(["invitada-alfa@ejemplo.test"],
            household.GetProperty("invitaciones").EnumerateArray().Select(invitation => invitation.GetProperty("correo").GetString()));
        Assert.DoesNotContain("zeta", household.GetRawText(), StringComparison.OrdinalIgnoreCase);
        var ofB = await env.B.Data("GET", "/api/hogar");
        Assert.Equal("Hogar ZETA", ofB.GetProperty("nombre").GetString());
        Assert.DoesNotContain("alfa", ofB.GetRawText(), StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain(TestApi.Email, ofB.GetRawText());
    }

    [Fact]
    public async Task A_no_puede_quitar_a_un_miembro_de_B_ni_anular_su_invitacion()
    {
        await using var env = await Env.Create();
        var b = await env.SeedB();
        await env.A.Fails("DELETE", $"/api/hogar/miembros/{MemberB}", null, 404, "NOT_FOUND", "Esa persona ya no está en el hogar.");
        await env.A.Fails("DELETE", "/api/hogar/miembros/usuario-zeta", null, 404, "NOT_FOUND", "Esa persona ya no está en el hogar.");
        await env.A.Fails("DELETE", $"/api/hogar/invitaciones/{b.Invitation}", null, 404, "NOT_FOUND", "Esa invitación ya no existe.");
        Assert.Equal(1L, await env.Test.Scalar("SELECT COUNT(*) FROM users WHERE id = ? AND household_id = ?", MemberB, HouseholdB));
        Assert.Single((await env.B.Data("GET", "/api/hogar")).GetProperty("invitaciones").EnumerateArray());
        // Quitado por su titular, el miembro de B pierde la sesión al momento.
        await using var member = await env.Host();
        await member.SignInAs("miembro-zeta@ejemplo.test", TestApi.Password);
        await member.Data("GET", "/api/data");
        await env.B.Data("DELETE", $"/api/hogar/miembros/{MemberB}");
        await member.Fails("GET", "/api/data", null, 401, "UNAUTHORIZED", Unauthorized);
    }

    [Fact]
    public async Task Tras_logout_ninguna_sonda_responde_con_datos()
    {
        await using var env = await Env.Create();
        var b = await env.SeedB();
        await env.SeedA();
        var cookie = env.A.Cookie;
        await env.A.Data("POST", "/api/auth/logout");
        env.A.Cookie = cookie;
        var access = ApiHost.ModuleRoutes().Registered.ToDictionary(route => $"{route.Method} {route.Pattern}", route => route.Access);
        foreach (var probe in Probes(b).Where(probe => probe.Pattern != "/api/auth/login"))
        {
            var (status, body) = await env.A.Call(probe.Method, probe.Path, probe.Body);
            var text = body.GetRawText();
            Assert.DoesNotContain("zeta", text, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("alfa", text, StringComparison.OrdinalIgnoreCase);
            if (access.TryGetValue($"{probe.Method} {probe.Pattern}", out var route) && route == CuentasClaras.Api.Common.RouteAccess.Session)
            {
                Assert.True(status == 401, $"{probe.Method} {probe.Path}: {status} {text}");
                Assert.Equal(Unauthorized, body.GetProperty("error").GetProperty("message").GetString());
            }
        }
        Assert.Equal("invitado", (await env.A.Data("GET", "/api/auth/me")).GetProperty("rol").GetString());
    }

    private static bool Matches(string path, string pattern)
    {
        var parts = path.Split('?')[0].Split('/');
        var expected = pattern.Split('/');
        return parts.Length == expected.Length && parts.Zip(expected).All(pair => pair.Second.StartsWith(':') ? pair.First.Length > 0 : pair.First == pair.Second);
    }

    private static object[] Defaults() => [.. DefaultCategories.All.Select(category => (object)CategoryBody(category.Id, category.Name, category.Order,
        category.Type, category.ParentId, category.BudgetCents))];

    private static object CategoryBody(string id, string name, double order, string type = "gasto", string? parentId = null, long? budgetCents = null) =>
        new { id, name, type, parentId, order, budgetCents };

    private static object Movement(string id, string concept, string categoryId) => new
    {
        id, concept, amountCents = 5430L, type = "gasto", categoryId, status = "realizado", paidDate = "2026-12-12", dueDate = (string?)null,
        notes = "", recurringId = (string?)null, occurrenceDate = (string?)null, installmentNumber = (int?)null, createdAt = Now, updatedAt = Now,
    };

    private static Dictionary<string, object?> Rule(string id, string concept, string[]? excludedDates = null) => new()
    {
        ["id"] = id, ["concept"] = concept, ["amountCents"] = 65000L, ["type"] = "gasto", ["categoryId"] = "g-vivienda-alquiler",
        ["frequency"] = "mensual", ["startDate"] = "2026-11-01", ["endDate"] = null, ["installments"] = null, ["notes"] = "",
        ["excludedDates"] = excludedDates ?? [], ["createdAt"] = Now, ["updatedAt"] = Now,
    };

    /// <summary>Una copia con datos en categorías, movimientos, recurrentes y fechas excluidas; ids repetidos y uno propio.</summary>
    private static object Backup(string mark, string own) => new
    {
        categories = Defaults().Append(CategoryBody("cat-propia", $"Propia {mark}", 99)).Append(CategoryBody($"cat-{own}", $"Solo {mark}", 100)).ToArray(),
        movements = new[] { Movement("mov-1", $"{mark} uno", "cat-propia"), Movement($"mov-{own}", $"{mark} solo", $"cat-{own}") },
        recurring = new[] { Rule("rec-1", $"{mark} regla", ["2026-12-01"]), Rule($"rec-{own}", $"{mark} solo regla") },
    };

    private static object Detail(string mark) => new
    {
        lines = new object[]
        {
            new { rawName = $"{mark} LECHE", alias = $"{mark} leche", quantity = 2, unit = "l", content = 1.5, unitPriceCents = 95, amountCents = 190, discountCents = 20, needsReview = false },
        },
        adjustments = new object[] { new { label = $"{mark} cupón", amountCents = -50, needsReview = false } },
    };

    private static Dictionary<string, object?> Ticket(string import, char source, string mark, string? movementId = null) => new()
    {
        ["importId"] = import, ["sourceFingerprint"] = new string(source, 64), ["storeName"] = $"Tienda {mark}", ["amountCents"] = 140L,
        ["paidDate"] = "2026-12-10", ["categoryId"] = "g-alimentacion-supermercado", ["movementId"] = movementId,
        ["separate"] = movementId is null, ["detail"] = Detail(mark),
    };

    private static object Alias(string movementId) =>
        new { alias = "ALFA alias", lines = new[] { new { movementId, revision = 0, position = 0 } } };

    /// <summary>La base con A (el hogar inicial, con la cuenta de ensayo) y B (hogar-zeta), un navegador para cada uno.</summary>
    private sealed class Env : IAsyncDisposable
    {
        public required TestDatabase Test { get; init; }
        public required MySqlDatabase Database { get; init; }
        public required FixedClock Clock { get; init; }
        public required string MailDir { get; init; }
        public required TestApi A { get; init; }
        public required TestApi B { get; init; }
        private readonly List<TestApi> extra = [];
        private MySqlConnector.MySqlConnection? snapshot;

        public static async Task<Env> Create()
        {
            var test = await TestDatabase.Create();
            var clock = new FixedClock(DateTimeOffset.Parse(Now, CultureInfo.InvariantCulture).ToUnixTimeMilliseconds());
            var (database, _) = await test.Open(clock);
            var mail = Path.Combine(Path.GetTempPath(), $"cuentas-buzon-{Guid.NewGuid():N}");
            var settings = new HostSettings(Port: 0, MailDir: mail);
            var a = await TestApi.Start(database, clock, settings: settings);
            await new MySqlAccountStore(database).InsertHousehold(HouseholdB, "Hogar ZETA", Now);
            await TestApi.SeedAccount(database, "zeta@ejemplo.test", householdId: HouseholdB, id: "usuario-zeta", name: "Persona ZETA");
            await TestApi.SeedAccount(database, "miembro-zeta@ejemplo.test", householdId: HouseholdB, role: "miembro", id: MemberB, name: "Miembro ZETA");
            var b = await TestApi.Start(database, clock, login: false, settings: settings);
            await b.SignInAs("zeta@ejemplo.test", TestApi.Password);
            return new Env { Test = test, Database = database, Clock = clock, MailDir = mail, A = a, B = b };
        }

        public async Task<TestApi> Host()
        {
            var api = await TestApi.Start(Database, Clock, login: false, settings: new HostSettings(Port: 0, MailDir: MailDir));
            extra.Add(api);
            return api;
        }

        /// <summary>B escribe en todas las tablas de su hogar con sus propias rutas.</summary>
        public async Task<IdsOfB> SeedB() => await Seed(B, "ZETA", "b", "invitada-zeta@ejemplo.test");

        /// <summary>A, igual, con los mismos ids repetidos y un miembro.</summary>
        public async Task SeedA()
        {
            await TestApi.SeedAccount(Database, "miembro-alfa@ejemplo.test", role: "miembro", id: "miembro-a", name: "Miembro ALFA");
            await Seed(A, "ALFA", "a", "invitada-alfa@ejemplo.test");
        }

        private static async Task<IdsOfB> Seed(TestApi api, string mark, string own, string invited)
        {
            await api.Data("PUT", "/api/data", Backup(mark, own));
            await api.Data("PUT", "/api/meta/lastBackupAt", new { value = $"copia {mark}" });
            var purchase = (await api.Data("POST", "/api/compras", Ticket($"lectura-{own}", own[0], mark))).GetProperty("movementId").GetString()!;
            var invitation = (await api.Data("POST", "/api/hogar/invitaciones", new { correo = invited }, 201)).GetProperty("id").GetString()!;
            return new IdsOfB(purchase, invitation);
        }

        /// <summary>Todas las filas de B, en texto y ordenadas: su hogar y cada tabla con household_id.</summary>
        public async Task<string> SnapshotB()
        {
            // Una sola conexión para todas las instantáneas: TestDatabase abre una nueva en cada consulta.
            snapshot ??= await Test.Connect();
            Task<List<string>> Query(string sql) =>
                MySqlCommands.Query(snapshot, null, sql, [HouseholdB], Row, TestContext.Current.CancellationToken);
            var lines = new List<string>();
            lines.AddRange(await Query("SELECT * FROM households WHERE id = ?"));
            foreach (var table in HouseholdTables)
                lines.AddRange((await Query($"SELECT * FROM {table} WHERE household_id = ?")).Select(row => $"{table}: {row}"));
            Assert.Contains(lines, line => line.StartsWith("purchase_adjustments: ", StringComparison.Ordinal));
            Assert.Contains(lines, line => line.StartsWith("recurring_excluded_dates: ", StringComparison.Ordinal));
            return string.Join("\n", lines.Order(StringComparer.Ordinal));
        }

        private static string Row(MySqlConnector.MySqlDataReader reader) => string.Join(" | ", Enumerable.Range(0, reader.FieldCount).Select(i =>
            reader.IsDBNull(i) ? "∅" : reader.GetValue(i) switch
            {
                byte[] bytes => Convert.ToHexString(bytes),
                DateTime date => date.ToString("O", CultureInfo.InvariantCulture),
                var value => Convert.ToString(value, CultureInfo.InvariantCulture),
            }));

        public async ValueTask DisposeAsync()
        {
            foreach (var api in extra) await api.DisposeAsync();
            await B.DisposeAsync();
            await A.DisposeAsync();
            await Database.DisposeAsync();
            await Test.DisposeAsync();
            if (Directory.Exists(MailDir)) Directory.Delete(MailDir, recursive: true);
        }
    }
}
