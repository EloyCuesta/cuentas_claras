using CuentasClaras.Application.Common;
using CuentasClaras.Domain.Finance;
using CuentasClaras.Infrastructure.Finance;

namespace CuentasClaras.Tests;

/// <summary>El almacén de finanzas contra MySQL: el hogar de cada operación y el detalle privado de una compra (líneas, ajustes y revisión).</summary>
[Trait("Categoria", TestDatabase.Category)]
public sealed class MySqlFinanceStoreTests
{
    private static readonly PurchaseDetail Detail = new(
    [
        new PurchaseLine("LECHE ENTERA", "Leche", 2m, "l", 1.5m, 95, 190, 0, false),
        new PurchaseLine("PLATANO", null, 0.75m, "kg", null, 199, 149, 10, false),
        new PurchaseLine("QUESO 250G", null, 1.5m, "ud", 0.25m, null, null, 0, true),
    ],
    [
        new PurchaseAdjustment("Cupón", -50, false),
        new PurchaseAdjustment("Redondeo", null, true),
    ]);

    private static Movement Expense(string id, Purchase? purchase) => new(id, "Tienda", 1234, "gasto", "g-alimentacion", "realizado",
        "2026-12-01", null, "", null, null, null, "2026-12-01T10:00:00.000Z", "2026-12-01T10:00:00.000Z", purchase);

    private static void SameDetail(PurchaseDetail expected, PurchaseDetail? actual)
    {
        Assert.NotNull(actual);
        Assert.Equal(expected.Lines, actual.Lines);
        Assert.Equal(expected.Adjustments, actual.Adjustments);
    }

    [Fact]
    public async Task Sin_hogar_el_almacen_falla_en_lugar_de_leer_todo()
    {
        await using var test = await TestDatabase.Create();
        var (database, _) = await test.Open();
        var store = new MySqlFinanceStore(database);
        Assert.Null(HouseholdScope.CurrentOrNull);
        var error = await Assert.ThrowsAsync<InvalidOperationException>(() => store.ReadAll());
        Assert.Equal("Sin hogar en esta operación.", error.Message);
        await Assert.ThrowsAsync<InvalidOperationException>(() => store.InsertMovement(Expense("m1", null)));
        Assert.Equal(0L, await test.Scalar("SELECT COUNT(*) FROM movements"));
    }

    [Fact]
    public async Task Cada_hogar_lee_y_escribe_solo_lo_suyo()
    {
        await using var test = await TestDatabase.Create();
        var (database, _) = await test.Open();
        var store = new MySqlFinanceStore(database);
        await database.Run("INSERT INTO households (id, name, created_at) VALUES ('hogar-b', 'Otro hogar', 'x')", [], TestContext.Current.CancellationToken);
        // El mismo id de categoría, de movimiento y de lectura en los dos hogares.
        Category[] categories = [new("c1", "Comida", "gasto", null, 0, null)];
        FinanceData Data(string concept) => new(categories,
            [Expense("m1", new Purchase("lectura-1", new string('a', 64), "Tienda", Detail)) with { Concept = concept, CategoryId = "c1" }], []);
        FinanceData before;
        using (HouseholdScope.Enter("hogar-b"))
        {
            await store.WriteAll(Data("De B"));
            await store.SetMeta("lastBackupAt", "b");
            before = await store.ReadAll();
        }
        using (HouseholdScope.Enter("hogar-inicial"))
        {
            await store.WriteAll(Data("De A"));
            var a = await store.ReadAll();
            Assert.Equal(["c1"], a.Categories.Select(category => category.Id));
            Assert.Equal(["De A"], a.Movements.Select(movement => movement.Concept));
            SameDetail(Detail, a.Movements[0].Purchase!.Detail);
            Assert.Equal("De A", (await store.GetMovement("m1"))!.Concept);
            Assert.Null(await store.GetMeta("lastBackupAt"));
            await store.SetMeta("lastBackupAt", "a");
            await store.DeleteMovement("m1");
            Assert.Null(await store.GetMovement("m1"));
            await store.WriteAll(new FinanceData(DefaultCategories.All, [], []));
        }
        using (HouseholdScope.Enter("hogar-b"))
        {
            var after = await store.ReadAll();
            Assert.Equal(before.Categories, after.Categories);
            Assert.Equal(["De B"], after.Movements.Select(movement => movement.Concept));
            SameDetail(Detail, after.Movements[0].Purchase!.Detail);
            Assert.Equal("b", await store.GetMeta("lastBackupAt"));
        }
        Assert.Equal(2L, await test.Scalar("SELECT COUNT(*) FROM meta"));
    }

    private static readonly string[] FinanceTables =
        ["purchase_lines", "purchase_adjustments", "purchases", "recurring_excluded_dates", "movements", "recurring_rules", "categories", "meta"];

    [Fact]
    public async Task EraseHousehold_borra_solo_el_hogar_abierto()
    {
        await using var test = await TestDatabase.Create();
        var (database, _) = await test.Open();
        var store = new MySqlFinanceStore(database);
        await database.Run("INSERT INTO households (id, name, created_at) VALUES ('hogar-b', 'Otro hogar', 'x')", [], TestContext.Current.CancellationToken);
        Category[] categories = [new("c1", "Comida", "gasto", null, 0, null)];
        RecurringRule rule = new("r1", "Alquiler", 5000, "gasto", "c1", "mensual", "2026-01-01", null, null, "", ["2026-02-01"],
            "2026-12-01T10:00:00.000Z", "2026-12-01T10:00:00.000Z");
        var data = new FinanceData(categories,
            [Expense("m1", new Purchase("lectura-1", new string('a', 64), "Tienda", Detail)) with { CategoryId = "c1" }], [rule]);
        foreach (var household in new[] { "hogar-b", "hogar-inicial" })
            using (HouseholdScope.Enter(household))
            {
                await store.WriteAll(data);
                await store.SetMeta("lastBackupAt", household);
            }
        foreach (var table in FinanceTables)
            Assert.True(Convert.ToInt64(await test.Scalar($"SELECT COUNT(*) FROM {table} WHERE household_id = 'hogar-b'"),
                System.Globalization.CultureInfo.InvariantCulture) > 0, $"{table} sin datos en el hogar de la prueba");
        var otherBefore = new Dictionary<string, long>();
        foreach (var table in FinanceTables)
            otherBefore[table] = Convert.ToInt64(await test.Scalar($"SELECT COUNT(*) FROM {table} WHERE household_id = 'hogar-inicial'"),
                System.Globalization.CultureInfo.InvariantCulture);

        using (HouseholdScope.Enter("hogar-b"))
            await store.EraseHousehold();

        foreach (var table in FinanceTables)
        {
            Assert.Equal(0L, await test.Scalar($"SELECT COUNT(*) FROM {table} WHERE household_id = 'hogar-b'"));
            Assert.Equal(otherBefore[table], Convert.ToInt64(await test.Scalar($"SELECT COUNT(*) FROM {table} WHERE household_id = 'hogar-inicial'"),
                System.Globalization.CultureInfo.InvariantCulture));
        }
        Assert.Equal(1L, await test.Scalar("SELECT COUNT(*) FROM households WHERE id = 'hogar-b'"));
    }

    [Fact]
    public async Task Sembrar_un_hogar_nuevo_pone_las_categorias_iniciales_solo_en_ese_hogar()
    {
        await using var test = await TestDatabase.Create();
        var (database, _) = await test.Open();
        await database.Run("INSERT INTO households (id, name, created_at) VALUES ('hogar-b', 'Otro hogar', 'x')", [], TestContext.Current.CancellationToken);
        await DefaultCategorySeed.Insert(database, "hogar-b", "2026-12-17T10:00:00.000Z");
        var store = new MySqlFinanceStore(database);
        using (HouseholdScope.Enter("hogar-b"))
            Assert.Equal(DefaultCategories.All.OrderBy(category => category.Id, StringComparer.Ordinal), await store.ListCategories());
        // La base nueva ya tenía las suyas en el hogar inicial, y no cambian.
        Assert.Equal((long)DefaultCategories.All.Count, await test.Scalar("SELECT COUNT(*) FROM categories WHERE household_id = 'hogar-inicial'"));
        Assert.Equal((long)DefaultCategories.All.Count * 2, await test.Scalar("SELECT COUNT(*) FROM categories"));
    }

    [Fact]
    public async Task El_almacen_devuelve_el_detalle_en_el_orden_de_las_lineas()
    {
        using var household = HouseholdScope.Enter("hogar-inicial");
        await using var test = await TestDatabase.Create();
        var (database, _) = await test.Open();
        var store = new MySqlFinanceStore(database);
        var purchase = new Purchase("lectura-1", new string('a', 64), "Tienda", Detail, 4);
        var bare = new Purchase("lectura-2", new string('b', 64), "Otra");
        await store.WriteAll(new FinanceData(DefaultCategories.All, [Expense("m1", purchase), Expense("m2", bare), Expense("m3", null)], []));

        var movements = (await store.ReadAll()).Movements;
        Assert.Equal(["m1", "m2", "m3"], movements.Select(movement => movement.Id));
        var read = movements[0].Purchase!;
        Assert.True(read.SameIdentity(purchase));
        Assert.Equal(4, read.Revision);
        SameDetail(Detail, read.Detail);
        Assert.Equal([2m, 0.75m, 1.5m], read.Detail!.Lines.Select(line => line.Quantity));
        // Sin líneas ni ajustes, la compra es solo la cabecera.
        Assert.Null(movements[1].Purchase!.Detail);
        Assert.Equal(0, movements[1].Purchase!.Revision);
        Assert.Null(movements[2].Purchase);

        var single = await store.GetMovement("m1");
        Assert.Equal(4, single!.Purchase!.Revision);
        SameDetail(Detail, single.Purchase.Detail);
    }

    [Fact]
    public async Task Bloquear_y_sustituir_el_detalle_cambia_las_lineas_y_la_revision_sin_tocar_el_gasto()
    {
        using var household = HouseholdScope.Enter("hogar-inicial");
        await using var test = await TestDatabase.Create();
        var (database, _) = await test.Open();
        var store = new MySqlFinanceStore(database);
        var movement = Expense("m1", null);
        await store.InsertMovement(movement);
        await store.InsertPurchase("m1", new Purchase("lectura-1", new string('a', 64), "Tienda", Detail));
        Assert.Null(await store.LockPurchase("otro"));
        var locked = await store.LockPurchase("m1");
        Assert.Equal(0, locked!.Revision);
        SameDetail(Detail, locked.Detail);

        var replaced = new PurchaseDetail([Detail.Lines[1] with { Alias = "Plátano" }], []);
        await store.ReplacePurchaseDetail("m1", replaced, 1);
        var after = await store.LockPurchase("m1");
        Assert.Equal(1, after!.Revision);
        SameDetail(replaced, after.Detail);
        Assert.Equal(movement, (await store.GetMovement("m1"))! with { Purchase = null });

        await store.ReplacePurchaseDetail("m1", null, 2);
        var empty = await store.LockPurchase("m1");
        Assert.Equal(2, empty!.Revision);
        Assert.Null(empty.Detail);
        Assert.Equal(0L, await test.Scalar("SELECT COUNT(*) FROM purchase_lines"));
        Assert.Equal(0L, await test.Scalar("SELECT COUNT(*) FROM purchase_adjustments"));
    }
}
