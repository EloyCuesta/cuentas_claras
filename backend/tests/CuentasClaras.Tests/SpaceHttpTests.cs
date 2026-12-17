using System.Globalization;
using System.Text.Json;
using CuentasClaras.Api.Composition;
using CuentasClaras.Domain.Finance;
using CuentasClaras.Infrastructure.Common.MySql;

namespace CuentasClaras.Tests;

/// <summary>
/// Los espacios Personal y Hogar sobre Kestrel y MySQL reales (bases cuentas_test_*): la cabecera X-Cuentas-Espacio elige
/// entre los dos hogares de la cuenta. A (la cuenta de ensayo) y B (un miembro) comparten el hogar inicial; cada una tiene
/// el suyo personal. Lo personal de A lleva «ALFA-PRIV» para buscarlo en las respuestas.
/// </summary>
[Trait("Categoria", TestDatabase.Category)]
public sealed class SpaceHttpTests
{
    private const string Now = "2026-12-17T10:00:00.000Z";
    private const string Private = "ALFA-PRIV";
    private const string Month = "/api/summary/month?year=2026&month=12&hoy=2026-12-17";
    private const string Year = "/api/summary/year?year=2026&hoy=2026-12-17";
    private static readonly string[] Spaces = ["hogar", "personal"];

    [Fact]
    public async Task Sin_cabecera_es_el_hogar_como_antes()
    {
        await using var env = await Env.Create();
        await env.A.Data("PUT", "/api/movements/mov-hogar", Movement("mov-hogar", "Compartido ALFA", 4200));

        env.A.Space = "hogar";
        Assert.Contains("Compartido ALFA", (await env.A.Data("GET", "/api/data")).GetRawText());
        env.A.Space = "personal";
        Assert.DoesNotContain("Compartido ALFA", (await env.A.Data("GET", "/api/data")).GetRawText());
        // B, del mismo hogar, también lo ve sin cabecera.
        Assert.Contains("Compartido ALFA", (await env.B.Data("GET", "/api/data")).GetRawText());
    }

    [Fact]
    public async Task Espacio_desconocido_da_400()
    {
        await using var env = await Env.Create();
        foreach (var space in new[] { "otro", "Personal", "HOGAR", "hogar,personal" })
        {
            env.A.Space = space;
            await env.A.Fails("GET", "/api/data", null, 400, "VALIDATION", "El espacio no es válido.");
            await env.A.Fails("PUT", "/api/movements/mov-x", Movement("mov-x", "No se guarda", 100), 400, "VALIDATION", "El espacio no es válido.");
        }
        Assert.Equal(0L, await env.Test.Scalar("SELECT COUNT(*) FROM movements WHERE id = 'mov-x'"));
        // Sin sesión manda el 401, y las rutas públicas no la leen.
        env.A.Space = "otro";
        await env.A.Fails("GET", "/api/data", null, 401, "UNAUTHORIZED", "Inicia sesión para ver esta sección.", guest: true);
        Assert.Equal(200, (await env.A.Call("GET", "/api/health")).Status);
        Assert.Equal(200, (await env.A.Call("GET", "/api/auth/me")).Status);
    }

    [Fact]
    public async Task Lo_personal_no_llega_a_nadie_mas()
    {
        await using var env = await Env.Create();
        env.A.Space = "personal";
        var movementId = (await env.A.Data("POST", "/api/compras", Ticket())).GetProperty("movementId").GetString()!;
        Assert.Contains(Private, (await env.A.Data("GET", "/api/data")).GetRawText());
        Assert.Equal(12345L, await env.Test.Scalar("SELECT amount_cents FROM movements WHERE id = ?", movementId));
        Assert.True(Convert.ToInt64(await env.Test.Scalar("SELECT COUNT(*) FROM purchase_lines WHERE movement_id = ?", movementId),
            CultureInfo.InvariantCulture) > 0);

        // Ni el Hogar de A ni ninguno de los espacios de B lo enseñan.
        env.A.Space = "hogar";
        foreach (var path in new[] { "/api/data", Month, Year })
            Assert.DoesNotContain(Private, (await env.A.Data("GET", path)).GetRawText());
        foreach (var space in Spaces)
        {
            env.B.Space = space;
            foreach (var path in new[] { "/api/data", Month, Year })
                Assert.DoesNotContain(Private, (await env.B.Data("GET", path)).GetRawText());

            // B apunta por id a la compra personal de A: la misma respuesta que con un id que no existe.
            await SameAs(env.B, "DELETE", $"/api/movements/{movementId}", null, "/api/movements/no-existe", null);
            object update = new { importId = "lectura-priv", revision = 0, detail = Detail("ZETA") };
            await SameAs(env.B, "PUT", $"/api/compras/{movementId}", update, "/api/compras/no-existe", update);
            await SameAs(env.B, "POST", "/api/compras/alias", Alias(movementId), "/api/compras/alias", Alias("no-existe"));
        }

        // Y sigue entera, como A la dejó.
        env.A.Space = "personal";
        var data = (await env.A.Data("GET", "/api/data")).GetRawText();
        Assert.Contains(Private, data);
        Assert.DoesNotContain("ZETA", data);
        Assert.Equal(12345L, await env.Test.Scalar("SELECT amount_cents FROM movements WHERE id = ?", movementId));
    }

    [Fact]
    public async Task El_total_del_hogar_no_cuenta_lo_personal()
    {
        await using var env = await Env.Create();
        await env.A.Data("PUT", "/api/movements/mov-hogar", Movement("mov-hogar", "Compartido ALFA", 4200));
        var before = await env.A.Data("GET", Month);
        env.A.Space = "personal";
        var personalBefore = await env.A.Data("GET", Month);

        await env.A.Data("POST", "/api/compras", Ticket());

        Assert.False(JsonElement.DeepEquals(personalBefore, await env.A.Data("GET", Month)));
        env.A.Space = "hogar";
        var after = await env.A.Data("GET", Month);
        Assert.True(JsonElement.DeepEquals(before, after), $"{before} ≠ {after}");
        Assert.True(JsonElement.DeepEquals(before, await env.B.Data("GET", Month)));
    }

    [Fact]
    public async Task Restaurar_en_personal_no_toca_el_hogar()
    {
        await using var env = await Env.Create();
        await env.A.Data("PUT", "/api/movements/mov-hogar", Movement("mov-hogar", "Compartido ALFA", 4200));
        await env.A.Data("POST", "/api/compras", Ticket());
        var before = await env.SnapshotShared();

        env.A.Space = "personal";
        await env.A.Data("PUT", "/api/data", new { categories = Defaults(), movements = Array.Empty<object>(), recurring = Array.Empty<object>() });

        Assert.Equal(before, await env.SnapshotShared());
        Assert.Empty((await env.A.Data("GET", "/api/data")).GetProperty("movements").EnumerateArray());
        env.A.Space = null;
        Assert.Contains("Compartido ALFA", (await env.A.Data("GET", "/api/data")).GetRawText());
    }

    [Fact]
    public async Task Hogar_y_miembros_ignoran_la_cabecera()
    {
        await using var env = await Env.Create();
        var shared = await env.A.Data("GET", "/api/hogar");
        Assert.Equal(2, shared.GetProperty("miembros").GetArrayLength());
        env.A.Space = "personal";
        Assert.True(JsonElement.DeepEquals(shared, await env.A.Data("GET", "/api/hogar")));
        // Invitar en Personal invita al hogar compartido.
        await env.A.Data("POST", "/api/hogar/invitaciones", new { correo = "invitada@ejemplo.test" }, 201);
        Assert.Equal(1L, await env.Test.Scalar(
            "SELECT COUNT(*) FROM account_tokens WHERE household_id = 'hogar-inicial' AND email_key = 'invitada@ejemplo.test'"));
    }

    [Fact]
    public async Task Quitar_a_un_miembro_desde_Personal_bloquea_el_hogar_compartido()
    {
        await using var env = await Env.Create();
        env.A.Space = "personal";
        // La primera petición crea los personales de A y de B antes de que nadie tenga la fila del hogar.
        await env.A.Data("GET", "/api/data");
        env.B.Space = "personal";
        await env.B.Data("GET", "/api/data");

        // Otra conexión tiene la fila del hogar compartido: quitar a B, aunque la petición venga de Personal, espera.
        var other = await env.Test.Connect();
        var holder = await other.BeginTransactionAsync(TestContext.Current.CancellationToken);
        await MySqlCommands.Query(other, holder, "SELECT id FROM households WHERE id = 'hogar-inicial' FOR UPDATE", [],
            reader => reader.GetString(0), TestContext.Current.CancellationToken);
        var removing = Task.Run(() => env.A.Data("DELETE", "/api/hogar/miembros/miembro-b"), TestContext.Current.CancellationToken);
        await Task.Delay(500, TestContext.Current.CancellationToken);
        Assert.False(removing.IsCompleted);
        await holder.CommitAsync(TestContext.Current.CancellationToken);
        await removing;
        Assert.Equal(0L, await env.Test.Scalar("SELECT COUNT(*) FROM users WHERE id = 'miembro-b'"));
    }

    /// <summary>Las dos peticiones responden exactamente igual (estado y sobre).</summary>
    private static async Task SameAs(TestApi api, string method, string path, object? body, string twin, object? twinBody)
    {
        var (status, envelope) = await api.Call(method, path, body);
        var other = await api.Call(method, twin, twinBody);
        Assert.True(status == other.Status && JsonElement.DeepEquals(envelope, other.Body), $"{method} {path}: {status} {envelope} ≠ {other.Status} {other.Body}");
    }

    private static object Movement(string id, string concept, long amountCents) => new
    {
        id, concept, amountCents, type = "gasto", categoryId = "g-alimentacion-supermercado", status = "realizado", paidDate = "2026-12-12",
        dueDate = (string?)null, notes = "", recurringId = (string?)null, occurrenceDate = (string?)null, installmentNumber = (int?)null,
        createdAt = Now, updatedAt = Now,
    };

    private static object[] Defaults() => [.. DefaultCategories.All.Select(category => (object)new
    {
        id = category.Id, name = category.Name, type = category.Type, parentId = category.ParentId, order = category.Order,
        budgetCents = category.BudgetCents,
    })];

    private static object Detail(string mark) => new
    {
        lines = new object[]
        {
            new { rawName = $"{mark} LECHE", alias = $"{mark} leche", quantity = 2, unit = "l", content = 1.5, unitPriceCents = 95, amountCents = 190, discountCents = 20, needsReview = false },
        },
        adjustments = new object[] { new { label = $"{mark} cupón", amountCents = -50, needsReview = false } },
    };

    /// <summary>La compra personal de A: «ALFA-PRIV», 12345 céntimos, con su detalle.</summary>
    private static Dictionary<string, object?> Ticket() => new()
    {
        ["importId"] = "lectura-priv", ["sourceFingerprint"] = new string('f', 64), ["storeName"] = Private, ["amountCents"] = 12345L,
        ["paidDate"] = "2026-12-10", ["categoryId"] = "g-alimentacion-supermercado", ["movementId"] = null, ["separate"] = true,
        ["detail"] = Detail(Private),
    };

    private static object Alias(string movementId) =>
        new { alias = "ZETA alias", lines = new[] { new { movementId, revision = 0, position = 0 } } };

    /// <summary>La base con A (la cuenta de ensayo, titular) y B (miembro), las dos en el hogar inicial.</summary>
    private sealed class Env : IAsyncDisposable
    {
        public required TestDatabase Test { get; init; }
        public required MySqlDatabase Database { get; init; }
        public required string MailDir { get; init; }
        public required TestApi A { get; init; }
        public required TestApi B { get; init; }

        public static async Task<Env> Create()
        {
            var test = await TestDatabase.Create();
            var clock = new FixedClock(DateTimeOffset.Parse(Now, CultureInfo.InvariantCulture).ToUnixTimeMilliseconds());
            var (database, _) = await test.Open(clock);
            var mail = Path.Combine(Path.GetTempPath(), $"cuentas-buzon-{Guid.NewGuid():N}");
            var settings = new HostSettings(Port: 0, MailDir: mail);
            var a = await TestApi.Start(database, clock, settings: settings);
            await TestApi.SeedAccount(database, "miembro-b@ejemplo.test", role: "miembro", id: "miembro-b", name: "Miembro B");
            var b = await TestApi.Start(database, clock, login: false, settings: settings);
            await b.SignInAs("miembro-b@ejemplo.test", TestApi.Password);
            return new Env { Test = test, Database = database, MailDir = mail, A = a, B = b };
        }

        /// <summary>Las filas de Finance del hogar compartido, en texto y ordenadas.</summary>
        public async Task<string> SnapshotShared()
        {
            var lines = new List<string>();
            foreach (var table in new[] { "categories", "recurring_rules", "recurring_excluded_dates", "movements", "meta", "purchases", "purchase_lines", "purchase_adjustments" })
                lines.AddRange((await Test.Query($"SELECT * FROM {table} WHERE household_id = 'hogar-inicial'", Row)).Select(row => $"{table}: {row}"));
            Assert.Contains(lines, line => line.StartsWith("movements: ", StringComparison.Ordinal));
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
            await B.DisposeAsync();
            await A.DisposeAsync();
            await Database.DisposeAsync();
            await Test.DisposeAsync();
            if (Directory.Exists(MailDir)) Directory.Delete(MailDir, recursive: true);
        }
    }
}
