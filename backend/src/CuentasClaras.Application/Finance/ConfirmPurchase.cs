using System.Text.Json;
using CuentasClaras.Application.Common;
using CuentasClaras.Domain.Finance;

namespace CuentasClaras.Application.Finance;

internal sealed record PurchaseRequest(Purchase Purchase, string PaidDate, long AmountCents, string CategoryId, string? MovementId, bool Separate)
{
    public bool Matches(Movement movement) => movement.CanHavePurchase() && movement.CategoryId == CategoryId
        && movement.PaidDate == PaidDate && movement.AmountCents == AmountCents;
}

public sealed record PurchaseResult(string MovementId, string Result, MovementView Movement);

/// <summary>El bloqueo de finanzas cubre tanto la detección del reintento como el gasto y su vínculo.</summary>
public sealed class ConfirmPurchase(IFinanceStore store, IClock clock, IIdGenerator ids, IUnitOfWork unitOfWork)
{
    public Task<PurchaseResult> Handle(JsonElement body)
    {
        var request = FinanceRequests.ReadConfirmation(body);
        return unitOfWork.Run(() => Confirm(request), LockName.Finance);
    }

    public Task<MovementView> Review(string movementId, JsonElement body)
    {
        var (importId, revision, detail) = FinanceRequests.ReadReview(body);
        return unitOfWork.Run(async () =>
        {
            var movement = await store.GetMovement(movementId);
            if (movement?.Purchase is not { } purchase || purchase.ImportId != importId || purchase.Revision != revision)
                throw new AppError("CONFLICT", "El ticket ha cambiado o ya no existe. Vuelve a cargar las compras.");
            await store.UpdatePurchaseDetail(movementId, detail, revision + 1);
            return MovementView.From(movement with { Purchase = purchase with { Detail = detail, Revision = revision + 1 } });
        }, LockName.Finance);
    }

    private async Task<PurchaseResult> Confirm(PurchaseRequest request)
    {
        var purchase = request.Purchase;
        var matches = await store.FindPurchases(purchase);
        if (matches.Count > 0)
        {
            // Una nueva lectura del mismo archivo puede tener otro importId. Las dos claves nunca deben apuntar a gastos distintos.
            var existing = matches[0];
            if (matches.Count != 1 || !request.Matches(existing)
                || existing.Purchase?.SourceFingerprint != purchase.SourceFingerprint || existing.Purchase.StoreName != purchase.StoreName
                || (request.MovementId is not null && request.MovementId != existing.Id))
                throw new AppError("CONFLICT", "Este ticket ya se confirmó con otros datos. Revisa el gasto en Movimientos.");
            return new(existing.Id, "existing", MovementView.From(existing));
        }

        Movement movement;
        if (request.MovementId is { } id)
        {
            var manual = await store.GetMovement(id);
            if (manual is null || manual.Purchase is not null || !request.Matches(manual))
                throw new AppError("CONFLICT", "El gasto elegido ya no se puede vincular. Revisa los movimientos.");
            movement = manual with { Purchase = purchase };
        }
        else
        {
            await CategoryCheck.Require(store, request.CategoryId, "gasto", "La compra");
            if (!request.Separate && await store.HasPaidExpense(request.PaidDate, request.AmountCents))
                throw new AppError("CONFLICT", "Ya hay un gasto pagado de ese importe en esa fecha. Revisa si es la misma compra.");
            var now = clock.NowIso();
            movement = new Movement(ids.NewId(), purchase.StoreName, request.AmountCents, "gasto", request.CategoryId,
                "realizado", request.PaidDate, null, "", null, null, null, now, now, purchase);
            await store.InsertMovement(movement);
        }
        await store.InsertPurchase(movement.Id, purchase);
        return new(movement.Id, request.MovementId is null ? "created" : "linked", MovementView.From(movement));
    }
}
