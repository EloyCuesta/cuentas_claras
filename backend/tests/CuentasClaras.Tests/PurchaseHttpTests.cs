using System.Text.Json;

namespace CuentasClaras.Tests;

[Trait("Categoria", TestDatabase.Category)]
public sealed class PurchaseHttpTests
{
    private const string Path = "/api/compras";
    private const string Category = "g-alimentacion-supermercado";
    private const string Date = "2026-10-10";

    private static Dictionary<string, object?> Ticket(string import = "lectura", char source = 'a', string? movement = null, bool separate = false) => new()
    {
        ["importId"] = import, ["sourceFingerprint"] = new string(source, 64), ["storeName"] = "Tienda",
        ["amountCents"] = 5251, ["paidDate"] = Date, ["categoryId"] = Category, ["movementId"] = movement, ["separate"] = separate,
    };

    [Fact]
    public async Task Revisa_solo_el_detalle_con_sesion_y_version_sin_duplicar_el_gasto()
    {
        await using var database = await TestDatabase.Create();
        await using var api = await Start(database);
        var ticket = Ticket();
        var detail = new { lines = new[] { new { rawName = "Arroz", quantity = 2, unit = "g", content = 500,
            amountCents = 450, discountCents = 50, needsReview = false } }, adjustments = Array.Empty<object>() };
        ticket["detail"] = detail;
        Assert.Equal(200, (await api.Call("POST", Path, ticket)).Status);
        var original = Assert.Single(await Movements(api));
        var url = Path + "/" + original.GetProperty("id").GetString();
        Assert.Equal(450, original.GetProperty("purchase").GetProperty("detail").GetProperty("lines")[0].GetProperty("amountCents").GetInt32());
        var edit = new { importId = "lectura", revision = 0, detail = new { lines = Array.Empty<object>(), adjustments = Array.Empty<object>() } };
        Assert.Equal(401, (await api.Call("PUT", url, edit, guest: true)).Status);
        var results = await Task.WhenAll(api.Call("PUT", url, edit), api.Call("PUT", url, edit));
        Assert.Equal([200, 409], results.Select(r => r.Status).Order().ToArray());
        await api.Call("POST", Path, ticket);
        var updated = Assert.Single(await Movements(api));
        Assert.Equal(5251, updated.GetProperty("amountCents").GetInt32());
        Assert.Empty(updated.GetProperty("purchase").GetProperty("detail").GetProperty("lines").EnumerateArray());
    }

    private static async Task<TestApi> Start(TestDatabase database)
    {
        var (opened, _) = await database.Open();
        return await TestApi.Start(opened);
    }

    private static async Task<JsonElement[]> Movements(TestApi api) =>
        [.. (await api.Data("GET", "/api/data")).GetProperty("movements").EnumerateArray()];

    [Fact]
    public async Task Exige_sesion_y_campos_validos_antes_de_crear_el_gasto()
    {
        await using var database = await TestDatabase.Create();
        await using var api = await Start(database);
        Assert.Equal(401, (await api.Call("POST", Path, Ticket(), guest: true)).Status);
        foreach (var (key, value) in new (string, object)[] {
            ("storeName", " "), ("importId", ""), ("sourceFingerprint", "abc"), ("amountCents", 0), ("amountCents", 10.1),
            ("paidDate", "2026-02-29"), ("categoryId", "i-nomina"), ("categoryId", "borrada"), ("separate", "true") })
        {
            var invalid = Ticket();
            invalid[key] = value;
            Assert.Equal(400, (await api.Call("POST", Path, invalid)).Status);
        }
        Assert.Equal(400, (await api.Call("POST", Path, Ticket(movement: "uno", separate: true))).Status);
        Assert.Empty(await Movements(api));
    }

    [Fact]
    public async Task Dos_moviles_y_el_reintento_tras_perder_la_respuesta_solo_registran_un_pago()
    {
        await using var database = await TestDatabase.Create();
        await using var api = await Start(database);
        await using var other = await Start(database);
        var results = await Task.WhenAll(api.Data("POST", Path, Ticket()), other.Data("POST", Path, Ticket("otra")));
        Assert.Equal(["created", "existing"], results.Select(r => r.GetProperty("result").GetString()).Order());
        var stored = Assert.Single(await Movements(api));
        Assert.Equal(5251, stored.GetProperty("amountCents").GetInt64());
        Assert.Equal("realizado", stored.GetProperty("status").GetString());
        Assert.Equal(Date, stored.GetProperty("paidDate").GetString());
        Assert.Equal(Category, stored.GetProperty("categoryId").GetString());
        Assert.Equal("Tienda", stored.GetProperty("concept").GetString());
        foreach (var response in results)
        {
            Assert.Equal(stored.GetProperty("id").GetString(), response.GetProperty("movementId").GetString());
            Assert.True(JsonElement.DeepEquals(stored, response.GetProperty("movement")));
        }
        var import = stored.GetProperty("purchase").GetProperty("importId").GetString()!;
        Assert.Equal("existing", (await api.Data("POST", Path, Ticket(import))).GetProperty("result").GetString());
        Assert.Equal(409, (await api.Call("POST", Path, Ticket(import, 'b', separate: true))).Status);
        Assert.Equal(409, (await api.Call("POST", Path, Ticket("otra-mas", movement: "otro"))).Status);
        foreach (var (key, value) in new (string, object)[] {
            ("amountCents", 123), ("paidDate", "2026-09-10"), ("categoryId", "g-ocio"), ("storeName", "Otra tienda") })
        {
            var changed = Ticket("nueva", separate: true);
            changed[key] = value;
            Assert.Equal(409, (await api.Call("POST", Path, changed)).Status);
        }
        Assert.Single(await Movements(api));
    }

    [Fact]
    public async Task Dos_fotos_distintas_del_mismo_pago_exigen_decidir_si_es_otra_compra()
    {
        await using var database = await TestDatabase.Create();
        await using var api = await Start(database);
        await using var other = await Start(database);
        var results = await Task.WhenAll(api.Call("POST", Path, Ticket()), other.Call("POST", Path, Ticket("otra", 'b')));
        Assert.Equal([200, 409], results.Select(r => r.Status).Order());
        Assert.Single(await Movements(api));
        var separate = results[0].Status == 409 ? Ticket(separate: true) : Ticket("otra", 'b', separate: true);
        Assert.Equal("created", (await api.Data("POST", Path, separate)).GetProperty("result").GetString());
        Assert.Equal("existing", (await api.Data("POST", Path, separate)).GetProperty("result").GetString());
        Assert.Equal(2, (await Movements(api)).Length);
        Assert.Equal(409, (await api.Call("POST", Path, Ticket("otra", 'a', separate: true))).Status);
    }

    [Fact]
    public async Task Vincula_solo_un_manual_compatible_sin_cambiar_su_concepto_ni_sumar_dos_veces()
    {
        await using var database = await TestDatabase.Create();
        await using var api = await Start(database);
        var manual = new
        {
            id = "manual", concept = "Compra de casa", categoryId = Category, amountCents = 5251, paidDate = Date,
            type = "gasto", status = "realizado", notes = "Mis notas", createdAt = "antes", updatedAt = "antes",
        };
        Assert.Equal(409, (await api.Call("POST", Path, Ticket(movement: "manual"))).Status);
        await api.Data("PUT", "/api/movements/manual", manual);
        Assert.Equal(409, (await api.Call("POST", Path, Ticket())).Status);
        var link = Ticket(movement: "manual");
        link["categoryId"] = "g-ocio";
        Assert.Equal(409, (await api.Call("POST", Path, link)).Status);
        link["categoryId"] = Category;
        var linked = await api.Data("POST", Path, link);
        Assert.Equal("linked", linked.GetProperty("result").GetString());
        Assert.Equal("existing", (await api.Data("POST", Path, link)).GetProperty("result").GetString());
        Assert.Equal(409, (await api.Call("POST", Path, Ticket("segunda", 'b', "manual"))).Status);
        var stored = Assert.Single(await Movements(api));
        Assert.True(JsonElement.DeepEquals(stored, linked.GetProperty("movement")));
        Assert.Equal(manual.concept, stored.GetProperty("concept").GetString());
        Assert.Equal(manual.notes, stored.GetProperty("notes").GetString());
    }

    [Fact]
    public async Task Un_pendiente_no_cuenta_como_pago_y_una_cuota_pagada_avisa_pero_no_se_vincula()
    {
        await using var database = await TestDatabase.Create();
        await using var api = await Start(database);
        var pending = new
        {
            id = "cuota", concept = "Pedido", categoryId = Category, amountCents = 5251, dueDate = Date,
            type = "gasto", status = "pendiente", notes = "", createdAt = "antes", updatedAt = "antes",
        };
        await api.Data("PUT", "/api/movements/cuota", pending);
        Assert.Equal(409, (await api.Call("POST", Path, Ticket(movement: "cuota"))).Status);
        var created = await api.Data("POST", Path, Ticket());
        await api.Data("DELETE", "/api/movements/" + created.GetProperty("movementId").GetString());
        await api.Data("PUT", "/api/movements/cuota", new
        {
            pending.id, pending.concept, pending.categoryId, pending.amountCents, pending.dueDate, pending.type,
            pending.notes, pending.createdAt, pending.updatedAt, status = "realizado", paidDate = Date,
            recurringId = "regla", occurrenceDate = Date,
        });
        Assert.Equal(409, (await api.Call("POST", Path, Ticket())).Status);
        Assert.Equal(409, (await api.Call("POST", Path, Ticket(movement: "cuota"))).Status);
        Assert.False(Assert.Single(await Movements(api)).TryGetProperty("purchase", out _));
    }

    [Fact]
    public async Task Si_falla_el_vinculo_se_revierte_el_pago_y_se_puede_reintentar()
    {
        await using var database = await TestDatabase.Create();
        await using var api = await Start(database);
        // La restricción de ensayo falla en la segunda escritura, después de insertar el movimiento.
        await database.Execute("ALTER TABLE purchases ADD CONSTRAINT fallo CHECK (import_id <> 'lectura')");
        Assert.Equal(409, (await api.Call("POST", Path, Ticket())).Status);
        Assert.Empty(await Movements(api));
        await database.Execute("ALTER TABLE purchases DROP CHECK fallo");
        Assert.Equal("created", (await api.Data("POST", Path, Ticket())).GetProperty("result").GetString());
        Assert.Single(await Movements(api));
    }
}
