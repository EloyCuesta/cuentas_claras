using System.Text.Json;
using CuentasClaras.Application.Common;
using CuentasClaras.Domain.Finance;

namespace CuentasClaras.Application.Finance;

/// <summary>El cuerpo de POST /api/movements/:id/space: el espacio de destino, su categoría y la revisión de la compra que se leyó.</summary>
internal sealed record MoveRequest(string Space, string CategoryId, int? Revision);

/// <summary>
/// Pasa un gasto o ingreso suelto al otro espacio de la cuenta (el otro hogar, <see cref="HouseholdScope.Other"/>), con su
/// compra, sus líneas, sus ajustes y su revisión: lo borra del hogar abierto y lo crea en el otro con el mismo id, la
/// categoría del destino y <c>updatedAt</c> de ahora. Bloquea los dos hogares antes de leer y comprueba todo antes de
/// escribir: todo o nada. Los recurrentes y las cuotas no se trasladan.
/// </summary>
public sealed class MoveMovement(IFinanceStore store, IClock clock, IUnitOfWork unitOfWork)
{
    public Task Handle(string movementId, JsonElement body)
    {
        var request = FinanceRequests.ReadMove(body);
        if (request.Space == HouseholdScope.Space) throw new AppError("VALIDATION", "El movimiento ya está en ese espacio.");
        return Execute(movementId, request);
    }

    private Task Execute(string movementId, MoveRequest request)
    {
        // ApiRouter abre siempre las rutas con sesión con el otro hogar de la cuenta: sin él, es un fallo interno.
        var other = HouseholdScope.Other ?? throw new InvalidOperationException("Sin el otro hogar de la cuenta.");
        return BothSpaces.Lock(unitOfWork, async () =>
        {
            await Move(movementId, request, other);
            return true;
        });
    }

    private async Task Move(string movementId, MoveRequest request, string other)
    {
        var current = HouseholdScope.Current;
        var movement = await store.GetMovement(movementId)
            ?? throw new AppError("NOT_FOUND", "Ese movimiento ya no existe. Vuelve a cargar las cuentas.");
        if (movement.RecurringId is not null || movement.InstallmentNumber is not null)
            throw new AppError("VALIDATION", "Un pago recurrente no se puede pasar a otro espacio: créalo de nuevo en el otro.");
        var purchase = movement.Purchase;
        // Sin revisión en el cuerpo no se sabe qué compra se leyó: es la misma respuesta que una antigua.
        if (purchase is not null && request.Revision != purchase.Revision)
            throw new AppError("CONFLICT", UpdatePurchase.ChangedMessage);

        var moved = movement with { CategoryId = request.CategoryId, UpdatedAt = clock.NowIso() };
        using (HouseholdScope.Enter(other, request.Space, current))
        {
            await CategoryCheck.Require(store, request.CategoryId, movement.Type, "El movimiento");
            if (purchase is not null && (await store.FindPurchases(purchase)).Count > 0)
                throw BothSpaces.TicketElsewhere(request.Space);
        }

        // Comprobado todo: el origen se va (la compra, sus líneas y sus ajustes, en cascada) y el destino lo recibe.
        await store.DeleteMovement(movementId);
        using (HouseholdScope.Enter(other, request.Space, current))
        {
            await store.InsertMovement(moved);
            if (purchase is not null) await store.InsertPurchase(movementId, purchase);
        }
    }
}
