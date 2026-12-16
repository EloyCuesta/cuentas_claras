namespace CuentasClaras.Domain.Finance;

/// <summary>
/// Un artículo del ticket privado (shared/finance/types.ts). Con <c>Content</c>, <c>Unit</c> es la unidad del envase
/// (2 × 1,5 l); sin él, mide la propia cantidad (0,75 kg). <c>AmountCents</c> va antes de descuentos y
/// <c>DiscountCents</c> es positivo.
/// </summary>
public sealed record PurchaseLine(string RawName, string? Alias, decimal Quantity, string Unit, decimal? Content, long? UnitPriceCents,
    long? AmountCents, long DiscountCents, bool NeedsReview);

/// <summary>Un ajuste del ticket privado (cupón, redondeo…), con su importe si se leyó.</summary>
public sealed record PurchaseAdjustment(string Label, long? AmountCents, bool NeedsReview);

/// <summary>
/// El detalle de la compra, en el orden del ticket. Las listas no comparan por valor: compara sus elementos.
/// </summary>
public sealed record PurchaseDetail(IReadOnlyList<PurchaseLine> Lines, IReadOnlyList<PurchaseAdjustment> Adjustments);

/// <summary>
/// Identidad del ticket privado. Solo el movimiento aporta importe, fecha y categoría. <c>Detail</c> es null si la
/// compra es solo la cabecera; <c>Revision</c> sube con cada cambio del detalle.
/// </summary>
public sealed record Purchase(string ImportId, string SourceFingerprint, string StoreName, PurchaseDetail? Detail = null, int Revision = 0)
{
    /// <summary>El mismo ticket: lectura, huella y tienda, sin mirar el detalle ni la revisión.</summary>
    public bool SameIdentity(Purchase other) =>
        ImportId == other.ImportId && SourceFingerprint == other.SourceFingerprint && StoreName == other.StoreName;
}

/// <summary>
/// Un movimiento (shared/finance/types.ts): importe positivo en céntimos, tipo «ingreso» o «gasto» y estado «pendiente»
/// o «realizado». Las fechas son texto AAAA-MM-DD; los instantes, el texto que mandó la web.
/// </summary>
public sealed record Movement(
    string Id,
    string Concept,
    long AmountCents,
    string Type,
    string CategoryId,
    string Status,
    string? PaidDate,
    string? DueDate,
    string Notes,
    string? RecurringId,
    string? OccurrenceDate,
    int? InstallmentNumber,
    string CreatedAt,
    string UpdatedAt,
    Purchase? Purchase = null)
{
    public bool CanHavePurchase() => Type == "gasto" && Status == "realizado" && PaidDate is not null
        && RecurringId is null && OccurrenceDate is null && InstallmentNumber is null;
}

/// <summary>Un pago recurrente: la regla y las fechas de sus vencimientos eliminados, que no se vuelven a crear.</summary>
public sealed record RecurringRule(
    string Id,
    string Concept,
    long AmountCents,
    string Type,
    string CategoryId,
    string Frequency,
    string StartDate,
    string? EndDate,
    int? Installments,
    string Notes,
    IReadOnlyList<string> ExcludedDates,
    string CreatedAt,
    string UpdatedAt);

/// <summary>Todas las finanzas: lo que lee GET /api/data y lo que sustituye una copia de seguridad.</summary>
public sealed record FinanceData(IReadOnlyList<Category> Categories, IReadOnlyList<Movement> Movements, IReadOnlyList<RecurringRule> Recurring);

/// <summary>Reglas de las categorías que usa el servidor (shared/finance/categories.ts).</summary>
public static class CategoryRules
{
    /// <summary>withDescendants: la categoría y sus subcategorías, en el orden de la lista.</summary>
    public static IReadOnlyList<string> WithDescendants(IReadOnlyList<Category> categories, string categoryId) =>
        [categoryId, .. categories.Where(category => category.ParentId == categoryId).Select(category => category.Id)];
}

/// <summary>Los metadatos que no forman parte de la copia (shared/finance/meta.ts).</summary>
public static class MetaKeys
{
    public static IReadOnlyList<string> All { get; } = ["lastBackupAt", "browserImportAt"];
}
