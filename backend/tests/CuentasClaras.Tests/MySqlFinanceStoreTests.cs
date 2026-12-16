using CuentasClaras.Domain.Finance;
using CuentasClaras.Infrastructure.Finance;

namespace CuentasClaras.Tests;

/// <summary>El almacén de finanzas contra MySQL: el detalle privado de una compra (líneas, ajustes y revisión).</summary>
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
    public async Task El_almacen_devuelve_el_detalle_en_el_orden_de_las_lineas()
    {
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
