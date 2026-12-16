namespace CuentasClaras.Domain.Tickets;

// Los tipos de shared/tickets/types.ts. En las propiedades opcionales de TypeScript (`x?:`), null
// significa «no está» (undefined): JSON.stringify no las escribe. Los number son double donde
// TypeScript calcula con decimales (pesos, confianzas, posiciones) y long donde son céntimos o
// cantidades enteras, que la validación ya exige.

/// <summary>Un rectángulo de la imagen, en píxeles.</summary>
public sealed record TicketBox(double X0, double Y0, double X1, double Y1);

/// <summary>De qué imagen y franja sale una línea, y dónde está.</summary>
public sealed record TicketSource(int ImageIndex, int SegmentIndex, TicketBox Box, double Width, double Height);

/// <summary>Una palabra del OCR con su confianza (0 a 100).</summary>
public sealed record OcrWord(string Text, double Confidence, TicketBox Box);

/// <summary>
/// Una línea leída de la imagen de un ticket. <see cref="Reread"/>: su banda de importes leída otra vez solo con cifras;
/// <see cref="Rereads"/>: otras lecturas independientes de esa banda (a otra escala), para votar el importe.
/// </summary>
public sealed record OcrLine(string Text, string? Reread, double? Confidence = null, IReadOnlyList<OcrWord>? Words = null, TicketSource? Source = null,
    IReadOnlyList<string>? Rereads = null);

/// <summary>Por qué el importe leído no coincide con el calculado y qué indica cada evidencia.</summary>
public sealed record TicketDiscrepancy(string Kind, string Verdict, long RecognizedCents, long CalculatedCents, string Explanation, IReadOnlyList<string> Reasons);

/// <summary>Un importe que la revisión ofrece como botón («Usar 9,90 €»), con su origen.</summary>
public sealed record TicketAmountOption(long Cents, string Origin);

/// <summary>Lo que leyó el OCR de una línea y por qué se eligió su importe.</summary>
public sealed record TicketEvidence(
    string Text,
    string? Reread,
    long? RecognizedCents,
    long? CalculatedCents,
    string SelectedBy,
    IReadOnlyList<string> Issues,
    string? Normalized = null,
    TicketDiscrepancy? Discrepancy = null,
    IReadOnlyList<TicketAmountOption>? Options = null,
    TicketSource? Source = null);

/// <summary>Un descuento, cupón o promoción del ticket. AmountCents con signo (los descuentos restan); null es desconocido, nunca cero.</summary>
public sealed record TicketAdjustment(string Id, string Label, string Kind, long? AmountCents, bool NeedsReview, string? OriginalText = null);

/// <summary>Un cálculo de céntimos con operandos que no son enteros seguros de JavaScript.</summary>
public sealed class TicketCalculationException() : InvalidOperationException("Cálculo monetario no válido");
