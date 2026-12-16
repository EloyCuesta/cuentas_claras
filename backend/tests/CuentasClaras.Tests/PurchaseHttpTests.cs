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

    private static async Task<TestApi> Start(TestDatabase database)
    {
        var (opened, _) = await database.Open();
        return await TestApi.Start(opened);
    }

    /// <summary>Dos líneas (una por envase y otra pesada) y un ajuste, con decimales que MySQL guarda con escala 6.</summary>
    private static object Detail(string first = "LECHE ENTERA 1L") => new
    {
        lines = new object[]
        {
            new { rawName = first, alias = "Leche", quantity = 2, unit = "l", content = 1.5, unitPriceCents = 95, amountCents = 190, discountCents = 20, needsReview = false },
            new { rawName = "PLATANO", alias = (string?)null, quantity = 0.75, unit = "kg", content = (double?)null, unitPriceCents = (long?)null, amountCents = 149, discountCents = 0, needsReview = true },
        },
        adjustments = new object[] { new { label = "Cupón", amountCents = -50, needsReview = false } },
    };

    private static Dictionary<string, object?> WithDetail(Dictionary<string, object?> ticket, object detail)
    {
        ticket["detail"] = detail;
        return ticket;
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

    [Fact]
    public async Task Confirmar_con_detalle_lo_guarda_y_lo_devuelve_con_revision_cero()
    {
        await using var database = await TestDatabase.Create();
        await using var api = await Start(database);
        var request = WithDetail(Ticket(), Detail());
        // La revisión la pone el servidor: una compra nueva empieza en 0.
        request["revision"] = 5;
        var created = await api.Data("POST", Path, request);
        Assert.Equal("created", created.GetProperty("result").GetString());
        var stored = Assert.Single(await Movements(api));
        Assert.True(JsonElement.DeepEquals(stored, created.GetProperty("movement")), stored.ToString());
        var purchase = stored.GetProperty("purchase");
        Assert.Equal(0, purchase.GetProperty("revision").GetInt32());
        Assert.True(JsonElement.DeepEquals(JsonSerializer.SerializeToElement(Detail()), purchase.GetProperty("detail")), purchase.ToString());
        // DECIMAL(13,6) vuelve como 2.000000: la API lo escribe como JSON.stringify.
        var lines = purchase.GetProperty("detail").GetProperty("lines");
        Assert.Equal("2", lines[0].GetProperty("quantity").GetRawText());
        Assert.Equal("1.5", lines[0].GetProperty("content").GetRawText());
        Assert.Equal("0.75", lines[1].GetProperty("quantity").GetRawText());
        Assert.Equal(2L, await database.Scalar("SELECT COUNT(*) FROM purchase_lines"));
        Assert.Equal(1L, await database.Scalar("SELECT COUNT(*) FROM purchase_adjustments"));
    }

    [Fact]
    public async Task Confirmar_solo_la_cabecera_no_guarda_lineas()
    {
        await using var database = await TestDatabase.Create();
        await using var api = await Start(database);
        await api.Data("POST", Path, Ticket());
        await api.Data("POST", Path, WithDetail(Ticket("vacia", 'b', separate: true), new { lines = Array.Empty<object>(), adjustments = Array.Empty<object>() }));
        foreach (var stored in await Movements(api))
        {
            var purchase = stored.GetProperty("purchase");
            Assert.False(purchase.TryGetProperty("detail", out _), purchase.ToString());
            Assert.Equal(0, purchase.GetProperty("revision").GetInt32());
        }
        Assert.Equal(0L, await database.Scalar("SELECT COUNT(*) FROM purchase_lines"));
        Assert.Equal(0L, await database.Scalar("SELECT COUNT(*) FROM purchase_adjustments"));
    }

    [Fact]
    public async Task Un_detalle_no_valido_da_400_sin_crear_nada()
    {
        await using var database = await TestDatabase.Create();
        await using var api = await Start(database);
        var negative = new { lines = new object[] { new { rawName = "X", alias = (string?)null, quantity = -1, unit = "ud", content = (double?)null,
            unitPriceCents = (long?)null, amountCents = 1, discountCents = 0, needsReview = false } }, adjustments = Array.Empty<object>() };
        await api.Fails("POST", Path, WithDetail(Ticket(), negative), 400, "VALIDATION", "La compra · artículo 1: cantidad no válida.");
        await api.Fails("POST", Path, WithDetail(Ticket(), new { lines = Array.Empty<object>() }), 400, "VALIDATION", "La compra: detalle de compra no válido.");
        Assert.Empty(await Movements(api));
    }

    [Fact]
    public async Task El_reintento_existing_no_reescribe_el_detalle()
    {
        await using var database = await TestDatabase.Create();
        await using var api = await Start(database);
        var first = await api.Data("POST", Path, WithDetail(Ticket(), Detail()));
        var retry = await api.Data("POST", Path, WithDetail(Ticket(), Detail("OTRA COSA")));
        Assert.Equal("existing", retry.GetProperty("result").GetString());
        var stored = Assert.Single(await Movements(api));
        Assert.True(JsonElement.DeepEquals(stored, first.GetProperty("movement")), stored.ToString());
        Assert.True(JsonElement.DeepEquals(stored, retry.GetProperty("movement")), retry.ToString());
        Assert.Equal("LECHE ENTERA 1L", stored.GetProperty("purchase").GetProperty("detail").GetProperty("lines")[0].GetProperty("rawName").GetString());
        Assert.Equal(0, stored.GetProperty("purchase").GetProperty("revision").GetInt32());
        Assert.Equal(2L, await database.Scalar("SELECT COUNT(*) FROM purchase_lines"));
    }

    [Fact]
    public async Task Vincular_un_manual_guarda_el_detalle()
    {
        await using var database = await TestDatabase.Create();
        await using var api = await Start(database);
        await api.Data("PUT", "/api/movements/manual", new
        {
            id = "manual", concept = "Compra de casa", categoryId = Category, amountCents = 5251, paidDate = Date,
            type = "gasto", status = "realizado", notes = "", createdAt = "antes", updatedAt = "antes",
        });
        var linked = await api.Data("POST", Path, WithDetail(Ticket(movement: "manual"), Detail()));
        Assert.Equal("linked", linked.GetProperty("result").GetString());
        var stored = Assert.Single(await Movements(api));
        Assert.True(JsonElement.DeepEquals(stored, linked.GetProperty("movement")), stored.ToString());
        Assert.True(JsonElement.DeepEquals(JsonSerializer.SerializeToElement(Detail()), stored.GetProperty("purchase").GetProperty("detail")));
    }

    [Fact]
    public async Task Si_falla_el_detalle_no_queda_ni_gasto_ni_compra()
    {
        await using var database = await TestDatabase.Create();
        await using var api = await Start(database);
        // La restricción de ensayo falla al guardar la segunda línea, después del movimiento, la compra y la primera línea.
        await database.Execute("ALTER TABLE purchase_lines ADD CONSTRAINT fallo CHECK (raw_name <> 'PLATANO')");
        Assert.Equal(409, (await api.Call("POST", Path, WithDetail(Ticket(), Detail()))).Status);
        Assert.Empty(await Movements(api));
        Assert.Equal(0L, await database.Scalar("SELECT COUNT(*) FROM purchases"));
        Assert.Equal(0L, await database.Scalar("SELECT COUNT(*) FROM purchase_lines"));
        await database.Execute("ALTER TABLE purchase_lines DROP CHECK fallo");
        Assert.Equal("created", (await api.Data("POST", Path, WithDetail(Ticket(), Detail()))).GetProperty("result").GetString());
        Assert.Equal(2L, await database.Scalar("SELECT COUNT(*) FROM purchase_lines"));
    }
}
