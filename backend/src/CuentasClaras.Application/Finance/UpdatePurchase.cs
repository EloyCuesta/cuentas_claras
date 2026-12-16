using System.Text.Json;
using CuentasClaras.Application.Common;
using CuentasClaras.Domain.Finance;

namespace CuentasClaras.Application.Finance;

/// <summary>El cuerpo de PUT /api/compras/:id: la lectura y la revisión que se abrieron, y el detalle nuevo (null: sin detalle).</summary>
internal sealed record PurchaseUpdateRequest(string ImportId, int Revision, PurchaseDetail? Detail);

/// <summary>
/// Revisa el detalle de una compra ya confirmada (PRO-01) sin tocar el gasto: ni importe, ni fecha, ni categoría. Con el
/// bloqueo de finanzas y la compra bloqueada, solo acepta la revisión vigente; cada cambio la sube en uno.
/// </summary>
public sealed class UpdatePurchase(IFinanceStore store, IUnitOfWork unitOfWork)
{
    /// <summary>El 409 de una revisión antigua o de otra lectura: la web relee y avisa sin perder lo escrito.</summary>
    internal const string ChangedMessage = "Esta compra ha cambiado en otro dispositivo. Vuelve a abrirla.";

    public Task<MovementView> Handle(string movementId, JsonElement body)
    {
        var request = FinanceRequests.ReadPurchaseUpdate(body);
        return unitOfWork.Run(() => Execute(movementId, request), LockName.Finance);
    }

    private async Task<MovementView> Execute(string movementId, PurchaseUpdateRequest request)
    {
        var purchase = await store.LockPurchase(movementId)
            ?? throw new AppError("NOT_FOUND", "Esa compra ya no existe. Vuelve a cargar las cuentas.");
        if (purchase.ImportId != request.ImportId || purchase.Revision != request.Revision)
            throw new AppError("CONFLICT", ChangedMessage);
        await store.ReplacePurchaseDetail(movementId, request.Detail, NextRevision(purchase));
        return MovementView.From((await store.GetMovement(movementId))!);
    }

    /// <summary>La revisión siguiente. La última que cabe en INT no admite más cambios: es un 409, no un desbordamiento.</summary>
    internal static int NextRevision(Purchase purchase) =>
        purchase.Revision < int.MaxValue ? purchase.Revision + 1 : throw new AppError("CONFLICT", ChangedMessage);
}
