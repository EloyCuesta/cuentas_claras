using System.Text.Json.Serialization;
using CuentasClaras.Domain.Finance;

namespace CuentasClaras.Application.Finance;

/// <summary>Una categoría como la devuelve la API, con los campos y el orden de Express.</summary>
public sealed record CategoryView(string Id, string Name, string Type, string? ParentId, double Order, long? BudgetCents)
{
    public static CategoryView From(Category category) =>
        new(category.Id, category.Name, category.Type, category.ParentId, category.Order, category.BudgetCents);
}

/// <summary>
/// El vínculo privado del ticket confirmado, con su revisión y, si lo tiene, su detalle. No contiene imágenes ni apunta al
/// catálogo compartido.
/// </summary>
public sealed record PurchaseView(
    string ImportId, string SourceFingerprint, string StoreName, int Revision,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] PurchaseDetailView? Detail)
{
    public static PurchaseView From(Purchase purchase) => new(
        purchase.ImportId, purchase.SourceFingerprint, purchase.StoreName, purchase.Revision,
        purchase.Detail is { } detail ? PurchaseDetailView.From(detail) : null);
}

/// <summary>El detalle de la compra con las claves de PurchaseDetail en TypeScript.</summary>
public sealed record PurchaseDetailView(IReadOnlyList<PurchaseLineView> Lines, IReadOnlyList<PurchaseAdjustmentView> Adjustments)
{
    public static PurchaseDetailView From(PurchaseDetail detail) => new(
        [.. detail.Lines.Select(line => new PurchaseLineView(line.RawName, line.Alias, Shortest(line.Quantity), line.Unit,
            line.Content is { } content ? Shortest(content) : null, line.UnitPriceCents, line.AmountCents, line.DiscountCents, line.NeedsReview))],
        [.. detail.Adjustments.Select(adjustment => new PurchaseAdjustmentView(adjustment.Label, adjustment.AmountCents, adjustment.NeedsReview))]);

    /// <summary>
    /// MySQL devuelve DECIMAL(13,6) con escala 6 (2.000000) y System.Text.Json escribe la escala: sin los ceros finales sale
    /// como JSON.stringify (2, 0.75, 1.5).
    /// </summary>
    private static decimal Shortest(decimal value) => value / 1.000000000000000000000000000000000m;
}

/// <summary>Un artículo del ticket privado (PurchaseLine).</summary>
public sealed record PurchaseLineView(
    string RawName, string? Alias, decimal Quantity, string Unit, decimal? Content, long? UnitPriceCents, long? AmountCents,
    long DiscountCents, bool NeedsReview);

/// <summary>Un ajuste del ticket privado.</summary>
public sealed record PurchaseAdjustmentView(string Label, long? AmountCents, bool NeedsReview);

/// <summary>Un movimiento como lo devuelve la API. Sin ticket conserva el formato anterior.</summary>
public sealed record MovementView(
    string Id, string Concept, long AmountCents, string Type, string CategoryId, string Status, string? PaidDate, string? DueDate,
    string Notes, string? RecurringId, string? OccurrenceDate, int? InstallmentNumber, string CreatedAt, string UpdatedAt,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] PurchaseView? Purchase)
{
    public static MovementView From(Movement movement) => new(
        movement.Id, movement.Concept, movement.AmountCents, movement.Type, movement.CategoryId, movement.Status,
        movement.PaidDate, movement.DueDate, movement.Notes, movement.RecurringId, movement.OccurrenceDate,
        movement.InstallmentNumber, movement.CreatedAt, movement.UpdatedAt, movement.Purchase is { } p
            ? PurchaseView.From(p) : null);
}

/// <summary>Un recurrente como lo devuelve la API, con sus fechas excluidas.</summary>
public sealed record RecurringView(
    string Id, string Concept, long AmountCents, string Type, string CategoryId, string Frequency, string StartDate,
    string? EndDate, int? Installments, string Notes, IReadOnlyList<string> ExcludedDates, string CreatedAt, string UpdatedAt)
{
    public static RecurringView From(RecurringRule rule) => new(
        rule.Id, rule.Concept, rule.AmountCents, rule.Type, rule.CategoryId, rule.Frequency, rule.StartDate, rule.EndDate,
        rule.Installments, rule.Notes, rule.ExcludedDates, rule.CreatedAt, rule.UpdatedAt);
}

/// <summary>GET /api/data: solo finanzas (categorías, movimientos y recurrentes), nunca la despensa.</summary>
public sealed record FinanceDataView(IReadOnlyList<CategoryView> Categories, IReadOnlyList<MovementView> Movements, IReadOnlyList<RecurringView> Recurring)
{
    public static FinanceDataView From(FinanceData data) => new(
        [.. data.Categories.Select(CategoryView.From)], [.. data.Movements.Select(MovementView.From)], [.. data.Recurring.Select(RecurringView.From)]);
}

/// <summary>GET /api/meta/:key: { value }, null si no se ha guardado.</summary>
public sealed record MetaView(string? Value);
