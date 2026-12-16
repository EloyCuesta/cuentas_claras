using System.Text.Json;
using CuentasClaras.Application.Common;
using CuentasClaras.Domain.Common;
using CuentasClaras.Domain.Finance;

namespace CuentasClaras.Application.Finance;

/// <summary>Una línea de una compra: el gasto, la revisión que se leyó y su posición (desde 0) en <c>detail.lines</c>.</summary>
internal sealed record ProductLineRef(string MovementId, int Revision, int Position);

/// <summary>El cuerpo de POST /api/compras/alias: el alias (null lo quita) y las líneas a las que se pone.</summary>
internal sealed record ProductRenameRequest(string? Alias, IReadOnlyList<ProductLineRef> Lines);

/// <summary>Las compras que ha cambiado RenameProduct, por id de su gasto.</summary>
public sealed record RenamedPurchases(IReadOnlyList<MovementView> Movements);

/// <summary>
/// Agrupa o separa productos (PRO-03): pone el mismo alias, o lo quita, en líneas de varias compras a la vez. Todo o nada:
/// bloquea las compras en orden de id antes de cambiar ninguna, exige la revisión vigente de cada una y sube cada revisión
/// una sola vez. No toca los gastos.
/// </summary>
public sealed class RenameProduct(IFinanceStore store, IUnitOfWork unitOfWork)
{
    public Task<RenamedPurchases> Handle(JsonElement body)
    {
        var request = FinanceRequests.ReadRename(body);
        return unitOfWork.Run(() => Execute(request), LockName.Finance);
    }

    private async Task<RenamedPurchases> Execute(ProductRenameRequest request)
    {
        var ids = request.Lines.Select(line => line.MovementId).Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal).ToList();
        // Primero se bloquean y comprueban todas; después se escribe. Un gasto sin compra es un cambio de otro dispositivo.
        var locked = new List<(string Id, Purchase Purchase)>();
        foreach (var id in ids)
            locked.Add((id, await store.LockPurchase(id) ?? throw new AppError("CONFLICT", UpdatePurchase.ChangedMessage)));
        foreach (var line in request.Lines)
            if (locked.Single(entry => entry.Id == line.MovementId).Purchase.Revision != line.Revision)
                throw new AppError("CONFLICT", UpdatePurchase.ChangedMessage);
        for (var i = 0; i < request.Lines.Count; i++)
        {
            var line = request.Lines[i];
            var lines = locked.Single(entry => entry.Id == line.MovementId).Purchase.Detail?.Lines ?? [];
            if (line.Position >= lines.Count)
                throw new AppError("VALIDATION", $"El producto · artículo {JsNumber.ToString(i + 1)}: esa compra no tiene ese artículo.");
        }

        var views = new List<MovementView>();
        foreach (var (id, purchase) in locked)
        {
            var positions = request.Lines.Where(line => line.MovementId == id).Select(line => line.Position).ToHashSet();
            var detail = purchase.Detail!;
            var renamed = detail with { Lines = [.. detail.Lines.Select((line, index) => positions.Contains(index) ? line with { Alias = request.Alias } : line)] };
            await store.ReplacePurchaseDetail(id, renamed, UpdatePurchase.NextRevision(purchase));
            views.Add(MovementView.From((await store.GetMovement(id))!));
        }
        return new RenamedPurchases(views);
    }
}
