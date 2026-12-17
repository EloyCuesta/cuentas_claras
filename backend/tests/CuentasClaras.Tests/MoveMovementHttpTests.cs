using System.Globalization;
using System.Text.Json;

namespace CuentasClaras.Tests;

/// <summary>
/// Pasar un gasto o ingreso suelto al otro espacio de la cuenta (POST /api/movements/:id/space), por HTTP sobre MySQL real:
/// se borra del hogar abierto y se crea en el otro con su compra, sus líneas, sus ajustes y su revisión. Todo o nada.
/// </summary>
[Trait("Categoria", TestDatabase.Category)]
public sealed class MoveMovementHttpTests
{
    private const string Created = "2026-11-01T08:00:00.000Z";
    private const string Now = "2026-12-17T10:00:00.000Z";
    private static readonly FixedClock Clock = new(DateTimeOffset.Parse(Now, CultureInfo.InvariantCulture).ToUnixTimeMilliseconds());
    private const string Shared = "hogar-inicial";
    private const string ElHogar = "Este ticket ya está apuntado en tu espacio Hogar.";
    private const string ElPersonal = "Este ticket ya está apuntado en tu espacio Personal.";

    private static string Path(string id) => $"/api/movements/{id}/space";

    private static Dictionary<string, object?> Movement(string id, string categoryId = "g-alimentacion", string type = "gasto") => new()
    {
        ["id"] = id, ["concept"] = "Compra suelta", ["amountCents"] = 1234, ["type"] = type, ["categoryId"] = categoryId,
        ["status"] = "realizado", ["paidDate"] = "2026-10-10", ["dueDate"] = null, ["notes"] = "nota", ["recurringId"] = null,
        ["occurrenceDate"] = null, ["installmentNumber"] = null, ["createdAt"] = Created, ["updatedAt"] = Created,
    };

    private static Dictionary<string, object?> Ticket(string import = "lectura", char source = 'a') => new()
    {
        ["importId"] = import, ["sourceFingerprint"] = new string(source, 64), ["storeName"] = "Tienda",
        ["amountCents"] = 5251, ["paidDate"] = "2026-10-10", ["categoryId"] = "g-alimentacion-supermercado",
        ["movementId"] = null, ["separate"] = false,
        ["detail"] = new
        {
            lines = new object[]
            {
                new { rawName = "LECHE", alias = "Leche", quantity = 2, unit = "l", content = 1.5, unitPriceCents = 95, amountCents = 190, discountCents = 20, needsReview = false },
                new { rawName = "PLATANO", alias = (string?)null, quantity = 0.75, unit = "kg", content = (double?)null, unitPriceCents = (long?)null, amountCents = 149, discountCents = 0, needsReview = true },
            },
            adjustments = new object[] { new { label = "Cupón", amountCents = -50, needsReview = false } },
        },
    };

    private static async Task<(TestDatabase Database, TestApi Api)> Start()
    {
        var database = await TestDatabase.Create();
        var (opened, _) = await database.Open(Clock);
        return (database, await TestApi.Start(opened, Clock));
    }

    private static async Task<JsonElement[]> Movements(TestApi api, string space)
    {
        api.Space = space;
        return [.. (await api.Data("GET", "/api/data")).GetProperty("movements").EnumerateArray()];
    }

    /// <summary>El hogar de cada espacio de la cuenta de ensayo.</summary>
    private static async Task<string> Household(TestDatabase database, string space) => space == "hogar" ? Shared
        : (string)(await database.Scalar("SELECT personal_household_id FROM users WHERE email_key = ?", TestApi.Email))!;

    /// <summary>Movimientos, compras, líneas y ajustes de un espacio, contados en la base.</summary>
    private static async Task<long[]> Rows(TestDatabase database, string space)
    {
        var household = await Household(database, space);
        var counts = new List<long>();
        foreach (var table in new[] { "movements", "purchases", "purchase_lines", "purchase_adjustments" })
            counts.Add(Convert.ToInt64(await database.Scalar($"SELECT COUNT(*) FROM {table} WHERE household_id = ?", household), CultureInfo.InvariantCulture));
        return [.. counts];
    }

    /// <summary>Confirma el ticket en el espacio abierto y sube su revisión a 1 con un cambio del detalle.</summary>
    private static async Task<(string Id, JsonElement Before)> TicketWithRevision(TestApi api)
    {
        var id = (await api.Data("POST", "/api/compras", Ticket())).GetProperty("movementId").GetString()!;
        var before = (await api.Data("PUT", $"/api/compras/{id}", new { importId = "lectura", revision = 0, detail = Ticket()["detail"] })).Clone();
        Assert.Equal(1, before.GetProperty("purchase").GetProperty("revision").GetInt32());
        return (id, before);
    }

    [Fact]
    public async Task Traslada_un_gasto_con_su_compra_y_lineas_de_hogar_a_personal()
    {
        var (database, api) = await Start();
        await using var _ = database;
        await using var __ = api;
        api.Space = "hogar";
        var (id, before) = await TicketWithRevision(api);

        var data = await api.Data("POST", Path(id), new { espacio = "personal", categoriaId = "g-ocio", revision = 1 });
        Assert.Equal(JsonValueKind.Null, data.ValueKind);

        Assert.Empty(await Movements(api, "hogar"));
        Assert.Equal(new long[] { 0L, 0L, 0L, 0L }, await Rows(database, "hogar"));
        var moved = Assert.Single(await Movements(api, "personal"));
        Assert.Equal(new long[] { 1L, 1L, 2L, 1L }, await Rows(database, "personal"));
        Assert.Equal(id, moved.GetProperty("id").GetString());
        Assert.Equal("g-ocio", moved.GetProperty("categoryId").GetString());
        Assert.Equal(Now, moved.GetProperty("updatedAt").GetString());
        // El resto del gasto y toda su compra (detalle y revisión) llegan tal cual.
        foreach (var field in new[] { "concept", "amountCents", "type", "status", "paidDate", "notes", "createdAt", "purchase" })
            Assert.True(JsonElement.DeepEquals(before.GetProperty(field), moved.GetProperty(field)), $"{field}: {moved}");
        Assert.Equal(1, moved.GetProperty("purchase").GetProperty("revision").GetInt32());
    }

    [Fact]
    public async Task Traslada_de_personal_a_hogar()
    {
        var (database, api) = await Start();
        await using var _ = database;
        await using var __ = api;
        api.Space = "personal";
        await api.Data("PUT", "/api/movements/mov-1", Movement("mov-1", "i-nomina", "ingreso"));

        await api.Data("POST", Path("mov-1"), new { espacio = "hogar", categoriaId = "i-extra" });

        Assert.Empty(await Movements(api, "personal"));
        var moved = Assert.Single(await Movements(api, "hogar"));
        var expected = new Dictionary<string, object?>(Movement("mov-1", "i-extra", "ingreso")) { ["updatedAt"] = Now };
        Assert.True(JsonElement.DeepEquals(JsonSerializer.SerializeToElement(expected), moved), moved.ToString());
    }

    [Fact]
    public async Task Mismo_espacio_da_400()
    {
        var (database, api) = await Start();
        await using var _ = database;
        await using var __ = api;
        foreach (var space in new[] { "hogar", "personal" })
        {
            api.Space = space;
            await api.Data("PUT", $"/api/movements/mov-{space}", Movement($"mov-{space}"));
            await api.Fails("POST", Path($"mov-{space}"), new { espacio = space, categoriaId = "g-ocio" }, 400, "VALIDATION",
                "El movimiento ya está en ese espacio.");
        }
        Assert.Single(await Movements(api, "hogar"));
        Assert.Single(await Movements(api, "personal"));
        // Un cuerpo sin espacio válido o sin categoría tampoco mueve nada.
        api.Space = "hogar";
        foreach (var body in new object[] { new { espacio = "otro", categoriaId = "g-ocio" }, new { espacio = "personal" },
            new { espacio = "personal", categoriaId = "g-ocio", revision = -1 } })
            Assert.Equal(400, (await api.Call("POST", Path("mov-hogar"), body)).Status);
        Assert.Single(await Movements(api, "hogar"));
    }

    [Fact]
    public async Task Recurrente_da_400()
    {
        var (database, api) = await Start();
        await using var _ = database;
        await using var __ = api;
        api.Space = "hogar";
        var rule = new Dictionary<string, object?>
        {
            ["id"] = "regla", ["concept"] = "Alquiler", ["amountCents"] = 65000, ["type"] = "gasto", ["categoryId"] = "g-vivienda-alquiler",
            ["frequency"] = "mensual", ["startDate"] = "2026-11-01", ["endDate"] = null, ["installments"] = null, ["notes"] = "",
            ["excludedDates"] = Array.Empty<string>(), ["createdAt"] = Created, ["updatedAt"] = Created,
        };
        await api.Data("PUT", "/api/recurring/regla", new { rule, horizon = "2026-12-31", markPaidBefore = (string?)null });
        var occurrence = (await Movements(api, "hogar"))[0].GetProperty("id").GetString()!;
        var before = await Rows(database, "hogar");

        await api.Fails("POST", Path(occurrence), new { espacio = "personal", categoriaId = "g-vivienda-alquiler" }, 400, "VALIDATION",
            "Un pago recurrente no se puede pasar a otro espacio: créalo de nuevo en el otro.");
        Assert.Equal(before, await Rows(database, "hogar"));
        Assert.Empty(await Movements(api, "personal"));
    }

    [Fact]
    public async Task Categoria_del_origen_no_vale_en_el_destino()
    {
        var (database, api) = await Start();
        await using var _ = database;
        await using var __ = api;
        api.Space = "hogar";
        await api.Data("PUT", "/api/categories/solo-hogar", new { id = "solo-hogar", name = "Solo del hogar", type = "gasto", parentId = (string?)null, order = 50, budgetCents = (long?)null });
        await api.Data("PUT", "/api/movements/mov-1", Movement("mov-1", "solo-hogar"));

        await api.Fails("POST", Path("mov-1"), new { espacio = "personal", categoriaId = "solo-hogar" }, 400, "VALIDATION",
            "El movimiento usa una categoría que no existe.");
        await api.Fails("POST", Path("mov-1"), new { espacio = "personal", categoriaId = "i-nomina" }, 400, "VALIDATION",
            "El movimiento es de gastos, pero su categoría es de ingresos.");
        var stayed = Assert.Single(await Movements(api, "hogar"));
        Assert.Equal("solo-hogar", stayed.GetProperty("categoryId").GetString());
        Assert.Empty(await Movements(api, "personal"));
    }

    [Fact]
    public async Task Revision_antigua_da_409_y_no_mueve_nada()
    {
        var (database, api) = await Start();
        await using var _ = database;
        await using var __ = api;
        api.Space = "hogar";
        var (id, _) = await TicketWithRevision(api);

        foreach (var revision in new int?[] { 0, null })
            await api.Fails("POST", Path(id), new { espacio = "personal", categoriaId = "g-ocio", revision }, 409, "CONFLICT",
                "Esta compra ha cambiado en otro dispositivo. Vuelve a abrirla.");
        Assert.Equal(new long[] { 1L, 1L, 2L, 1L }, await Rows(database, "hogar"));
        Assert.Equal(new long[] { 0L, 0L, 0L, 0L }, await Rows(database, "personal"));
    }

    [Fact]
    public async Task Ticket_ya_en_destino_da_409_y_no_mueve_nada()
    {
        var (database, api) = await Start();
        await using var _ = database;
        await using var __ = api;
        // El mismo ticket en los dos espacios solo puede llegar de antes de la Tarea 4: se siembra con la copia de seguridad.
        api.Space = "personal";
        var personalId = (await api.Data("POST", "/api/compras", Ticket())).GetProperty("movementId").GetString()!;
        var personalData = await api.Data("GET", "/api/data");
        api.Space = "hogar";
        var shared = await api.Data("GET", "/api/data");
        var copy = JsonSerializer.Deserialize<JsonElement>(personalData.GetProperty("movements").GetRawText());
        var movement = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(copy[0].GetRawText())!;
        movement["id"] = JsonSerializer.SerializeToElement("mov-hogar");
        await api.Data("PUT", "/api/data", new { categories = shared.GetProperty("categories"), movements = new[] { movement }, recurring = Array.Empty<object>() });
        var hogarBefore = await Rows(database, "hogar");
        var personalBefore = await Rows(database, "personal");

        await api.Fails("POST", Path("mov-hogar"), new { espacio = "personal", categoriaId = "g-ocio", revision = 0 }, 409, "CONFLICT", ElPersonal);
        api.Space = "personal";
        await api.Fails("POST", Path(personalId), new { espacio = "hogar", categoriaId = "g-ocio", revision = 0 }, 409, "CONFLICT", ElHogar);
        Assert.Equal(hogarBefore, await Rows(database, "hogar"));
        Assert.Equal(personalBefore, await Rows(database, "personal"));
    }

    [Fact]
    public async Task Movimiento_de_otro_miembro_en_su_personal_da_404()
    {
        await using var database = await TestDatabase.Create();
        var (opened, _) = await database.Open(Clock);
        await using var a = await TestApi.Start(opened, Clock);
        await TestApi.SeedAccount(opened, "miembro-b@ejemplo.test", role: "miembro", id: "miembro-b", name: "Miembro B");
        await using var b = await TestApi.Start(opened, Clock, login: false);
        await b.SignInAs("miembro-b@ejemplo.test", TestApi.Password);
        b.Space = "personal";
        await b.Data("PUT", "/api/movements/mov-b", Movement("mov-b"));

        const string Gone = "Ese movimiento ya no existe. Vuelve a cargar las cuentas.";
        a.Space = "hogar";
        await a.Fails("POST", Path("mov-b"), new { espacio = "personal", categoriaId = "g-ocio" }, 404, "NOT_FOUND", Gone);
        a.Space = "personal";
        await a.Fails("POST", Path("mov-b"), new { espacio = "hogar", categoriaId = "g-ocio" }, 404, "NOT_FOUND", Gone);
        await a.Fails("POST", Path("no-existe"), new { espacio = "hogar", categoriaId = "g-ocio" }, 404, "NOT_FOUND", Gone);
        var kept = Assert.Single(await Movements(b, "personal"));
        Assert.Equal("g-alimentacion", kept.GetProperty("categoryId").GetString());
        Assert.Empty(await Movements(a, "personal"));
        Assert.Empty(await Movements(a, "hogar"));
    }
}
