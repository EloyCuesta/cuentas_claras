using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using CuentasClaras.Domain.Common;
using CuentasClaras.Domain.Tickets;
using static CuentasClaras.Tests.CorpusJson;

namespace CuentasClaras.Tests;

/// <summary>
/// Ejecuta en C# cada operación del corpus de reglas de tickets (fixtures/migration/rules-tickets.json),
/// con las entradas tal cual, y escribe el resultado con la forma del JSON de TypeScript: las mismas
/// claves, sin las propiedades undefined, un Map como lista de pares y un error como { throws }.
/// El ejecutor de TypeScript equivalente es tests/ticketRules.ts.
/// </summary>
internal static partial class TicketRulesCorpus
{
    private static readonly Dictionary<string, Func<JsonElement, JsonNode?>> Operations = new(StringComparer.Ordinal)
    {
        // shared/common
        ["formatEuros"] = input => String(Money.FormatEuros(Long(input, "cents"), TextOrNull(input, "sign") == "always")),
        ["isValidISODate"] = input => JsonValue.Create(Get(input, "value") is { ValueKind: JsonValueKind.String } value && IsoDates.IsValid(Text(value))),
        ["toISODate"] = input => String(IsoDates.ToIsoDate((int)Long(input, "year"), (int)Long(input, "month"), (int)Long(input, "day"))),
        // JavaScript: toLocaleLowerCase('es'), lo que porta JsCase (TicketParser pone así el nombre de la tienda)
        ["toLocaleLowerCaseEach"] = input => Strings(Items(input, "texts").Select(text => JsCase.ToLower(Text(text)))),
        // shared/tickets/ticketText.ts
        ["nameKey"] = input => String(TicketText.NameKey(Text(input, "text"))),
        ["nameKeyEach"] = input => Strings(Items(input, "texts").Select(text => TicketText.NameKey(Text(text)))),
        ["similarity"] = input => Number(TicketText.Similarity(Text(input, "a"), Text(input, "b"))),
        // shared/tickets/ticketArithmetic.ts
        ["roundRatio"] = input => Number(TicketArithmetic.RoundRatio(Double(input, "numerator"), Double(input, "denominator"))),
        // shared/tickets/ticketEvidence.ts
        ["singleDigitEdit"] = input => String(TicketEvidenceRules.SingleDigitEdit(Text(input, "read"), Text(input, "expected"))),
        ["singleEditVariants"] = input => Strings(TicketEvidenceRules.SingleEditVariants(Text(input, "digits"))),
        ["printedDigits"] = input => String(TicketEvidenceRules.PrintedDigits(Long(input, "cents"))),
        ["assessUnits"] = input => Json(TicketEvidenceRules.AssessUnits(ReadAmountEvidence(Get(input, "input")), Long(Get(input, "input"), "unitCents"), Long(Get(input, "input"), "quantity"))),
        ["assessWeight"] = input => Json(TicketEvidenceRules.AssessWeight(ReadAmountEvidence(Get(input, "input")), Long(Get(input, "input"), "grams"), Long(Get(input, "input"), "pricePerKgCents"))),
        // shared/tickets/ticketParse.ts
        ["linesFromText"] = input => Array(TicketParser.LinesFromText(Text(input, "text")).Select(Json)),
        ["mergePages"] = input => Array(TicketParser.MergePages(ReadPages(input)).Select(Json)),
        ["parseTicket"] = input => Json(TicketParser.ParseTicket(ReadPages(input))),
        ["readTaxGroups"] = input => Array(TicketParser.ReadTaxGroups([.. Items(input, "lines").Select(ReadOcrLine)]).Select(Json)),
        ["checkTaxGroups"] = input => Json(TicketParser.CheckTaxGroups(
            [.. Items(input, "lines").Select(line => new TaxLine(LongOrNull(line, "amountCents"), Long(line, "discountCents"), TextOrNull(line, "taxCode")))],
            Has(input, "groups") ? [.. Items(input, "groups").Select(ReadTaxGroup)] : null,
            Has(input, "adjustments") ? [.. Items(input, "adjustments").Select(adjustment => LongOrNull(adjustment, "amountCents"))] : null)),
        ["checkTicket"] = input => Json(TicketParser.CheckTicket(
            [.. Items(input, "lines").Select(line => new CheckLine(LongOrNull(line, "amountCents"), Long(line, "discountCents"), BoolOrNull(line, "pending") == true))],
            LongOrNull(input, "totalCents"),
            Has(input, "adjustments") ? [.. Items(input, "adjustments").Select(adjustment => LongOrNull(adjustment, "amountCents"))] : null,
            BoolOrNull(Get(input, "options"), "incomplete") == true)),
        ["endsProducts"] = input => JsonValue.Create(TicketParser.EndsProducts(Text(input, "text"))),
        ["checkLabels"] = _ => Object([.. TicketParser.CheckLabels.Select(label => (label.Key, (object?)label.Value))]),
        // server/modules/tickets/domain/ticketIdentity.ts: el texto o las partes y su SHA-256, como el Hasher
        ["pastedTextSource"] = input =>
        {
            var source = TicketIdentity.PastedTextSource(Text(input, "text"));
            return Object(("source", source), ("sha256", Sha256([new FingerprintPart(source, null)])));
        },
        ["imagesSource"] = input =>
        {
            byte[][] images = [
                .. Items(input, "files").Select(path => File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "Fixtures", "tickets", Path.GetFileName(Text(path))))),
                .. Items(input, "images").Select(image => Convert.FromBase64String(Text(image))),
            ];
            var parts = TicketIdentity.ImagesSource(images);
            return Object(("parts", Array(parts.Select(part => part.Bytes is { } bytes
                ? Object(("length", bytes.Length), ("sha256", Sha256([new FingerprintPart(null, bytes)])))
                : String(part.Text)))), ("sha256", Sha256(parts)));
        },
    };

    /// <summary>
    /// SHA-256 de las partes como Sha256Hasher de Express (hash.update de Node): los textos en UTF-8 con
    /// U+FFFD en lugar de un sustituto suelto (Encoding.UTF8 hace lo mismo) y los bytes tal cual.
    /// </summary>
    private static string Sha256(IEnumerable<FingerprintPart> parts)
    {
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        foreach (var part in parts) hash.AppendData(part.Bytes ?? Encoding.UTF8.GetBytes(part.Text!));
        return Convert.ToHexStringLower(hash.GetHashAndReset());
    }

    /// <summary>La operación de tickets que queda en rules.json (BASE-01).</summary>
    private static readonly Dictionary<string, Func<JsonElement, JsonNode?>> BaseOperations = new(StringComparer.Ordinal)
    {
        ["roundRatio"] = input => Number(TicketArithmetic.RoundRatio(Double(input, "numerator"), Double(input, "denominator"))),
    };

    public static IReadOnlyCollection<string> Ported => Operations.Keys;

    public static IReadOnlyCollection<string> BasePorted => BaseOperations.Keys;

    public static JsonNode? Run(string operation, JsonElement input) => Execute(Operations, operation, input);

    public static JsonNode? RunBase(string operation, JsonElement input) => Execute(BaseOperations, operation, input);

    private static JsonNode? Execute(Dictionary<string, Func<JsonElement, JsonNode?>> operations, string operation, JsonElement input)
    {
        if (!operations.TryGetValue(operation, out var run))
            throw new InvalidOperationException($"La operación «{operation}» no tiene regla en C#.");
        try
        {
            return run(input);
        }
        catch (TicketCalculationException error)
        {
            // TypeScript lanza Error('Cálculo monetario no válido'): el corpus guarda { throws: mensaje }.
            return Object(("throws", error.Message));
        }
    }

    // -------------------------------------------------------------------------------------------
    // Entradas: del JSON del corpus a los tipos de C#, sin completar nada que no esté.

    private static TicketBox ReadBox(JsonElement box) => new(Double(box, "x0"), Double(box, "y0"), Double(box, "x1"), Double(box, "y1"));

    private static TicketSource? ReadSource(JsonElement source) => source.ValueKind != JsonValueKind.Object ? null :
        new((int)Long(source, "imageIndex"), (int)Long(source, "segmentIndex"), ReadBox(Get(source, "box")), Double(source, "width"), Double(source, "height"));

    private static OcrLine ReadOcrLine(JsonElement line) => new(
        Text(line, "text"), TextOrNull(line, "reread"), DoubleOrNull(line, "confidence"),
        Has(line, "words") ? [.. Items(line, "words").Select(word => new OcrWord(Text(word, "text"), Double(word, "confidence"), ReadBox(Get(word, "box"))))] : null,
        ReadSource(Get(line, "source")),
        Has(line, "rereads") ? [.. Items(line, "rereads").Select(Text)] : null);

    private static IReadOnlyList<IReadOnlyList<OcrLine>> ReadPages(JsonElement input) =>
        [.. Items(input, "pages").Select(page => (IReadOnlyList<OcrLine>)[.. page.EnumerateArray().Select(ReadOcrLine)])];

    private static TicketTaxGroup ReadTaxGroup(JsonElement group) => new(
        Text(group, "code"), Long(group, "rateBasisPoints"), Long(group, "baseCents"), Long(group, "taxCents"), Long(group, "grossCents"));

    private static AmountReading ReadAmountReading(JsonElement reading) =>
        new(Long(reading, "cents"), Text(reading, "rawDigits"), BoolOrNull(reading, "malformed") ?? false, TextOrNull(reading, "printed"));

    private static AmountEvidence ReadAmountEvidence(JsonElement input) => new(
        ReadAmountReading(Get(input, "recognized")), [.. Items(input, "readings").Select(ReadAmountReading)],
        BoolOrNull(input, "inputsStable") ?? false, BoolOrNull(input, "amountStable") ?? false,
        Get(input, "confidence") is { ValueKind: JsonValueKind.Object } confidence ? new OcrConfidence(DoubleOrNull(confidence, "amount"), DoubleOrNull(confidence, "inputs")) : null);

    // -------------------------------------------------------------------------------------------
    // Salidas: de los tipos de C# al JSON que escribiría JSON.stringify.

    private static JsonObject Json(TicketBox box) => Object(("x0", box.X0), ("y0", box.Y0), ("x1", box.X1), ("y1", box.Y1));

    private static JsonObject Json(TicketSource source) => Object(
        ("imageIndex", source.ImageIndex), ("segmentIndex", source.SegmentIndex), ("box", Json(source.Box)), ("width", source.Width), ("height", source.Height));

    private static JsonObject Json(OcrLine line) => Object(
        ("text", line.Text), ("reread", line.Reread), ("confidence", OrOmit(line.Confidence)),
        ("words", line.Words is null ? Omit : Array(line.Words.Select(word => Object(("text", word.Text), ("confidence", word.Confidence), ("box", Json(word.Box)))))),
        ("source", line.Source is null ? Omit : Json(line.Source)),
        ("rereads", line.Rereads is null ? Omit : Strings(line.Rereads)));

    private static JsonObject? Json(TicketDiscrepancy? discrepancy) => discrepancy is null ? null : Object(
        ("kind", discrepancy.Kind), ("verdict", discrepancy.Verdict), ("recognizedCents", discrepancy.RecognizedCents),
        ("calculatedCents", discrepancy.CalculatedCents), ("explanation", discrepancy.Explanation), ("reasons", Strings(discrepancy.Reasons)));

    private static JsonObject Json(TicketEvidence evidence) => Object(
        ("text", evidence.Text), ("reread", evidence.Reread), ("normalized", OrOmit(evidence.Normalized)),
        ("recognizedCents", evidence.RecognizedCents), ("calculatedCents", evidence.CalculatedCents), ("selectedBy", evidence.SelectedBy),
        ("issues", Strings(evidence.Issues)),
        ("discrepancy", evidence.Discrepancy is null ? Omit : Json(evidence.Discrepancy)!),
        ("options", evidence.Options is null ? Omit : Array(evidence.Options.Select(option => Object(("cents", option.Cents), ("origin", option.Origin))))),
        ("source", evidence.Source is null ? Omit : Json(evidence.Source)));

    private static JsonObject Json(TicketAdjustment adjustment) => Object(
        ("id", adjustment.Id), ("label", adjustment.Label), ("kind", adjustment.Kind), ("amountCents", adjustment.AmountCents),
        ("needsReview", adjustment.NeedsReview), ("originalText", OrOmit(adjustment.OriginalText)));

    private static JsonObject Json(TicketCheck check) => Object(
        ("status", check.Status), ("linesTotalCents", check.LinesTotalCents), ("differenceCents", check.DifferenceCents),
        ("unreadable", check.Unreadable), ("pending", check.Pending));

    private static JsonObject Json(TicketTaxGroup group) => Object(
        ("code", group.Code), ("rateBasisPoints", group.RateBasisPoints), ("baseCents", group.BaseCents), ("taxCents", group.TaxCents), ("grossCents", group.GrossCents));

    private static JsonObject Json(TaxGroupsCheck check) => Object(
        ("conclusive", check.Conclusive), ("mismatches", check.Mismatches),
        ("groups", Array(check.Groups.Select(group => Object(
            ("code", group.Code), ("grossCents", group.GrossCents), ("linesCents", group.LinesCents), ("differenceCents", group.DifferenceCents))))));

    private static JsonObject Json(ParsedTicketLine line) => Object(
        ("position", line.Position), ("rawName", line.RawName), ("key", line.Key), ("quantity", line.Quantity), ("unitPriceCents", line.UnitPriceCents),
        ("amountCents", line.AmountCents), ("discountCents", line.DiscountCents), ("weightKg", line.WeightKg), ("pricePerKgCents", line.PricePerKgCents),
        ("taxCode", line.TaxCode), ("flags", Strings(line.Flags)), ("evidence", Json(line.Evidence)));

    private static JsonObject Json(ParsedTicket ticket) => Object(
        ("store", ticket.Store), ("storeName", ticket.StoreName), ("address", ticket.Address), ("date", ticket.Date), ("time", ticket.Time),
        ("totalCents", ticket.TotalCents), ("lines", Array(ticket.Lines.Select(Json))), ("check", Json(ticket.Check)),
        ("adjustments", Array(ticket.Adjustments.Select(Json))), ("issues", Strings(ticket.Issues)),
        ("taxGroups", Array(ticket.TaxGroups.Select(Json))), ("paymentMethod", ticket.PaymentMethod),
        ("nonProducts", ticket.NonProducts is null ? Omit : Array(ticket.NonProducts.Select(line =>
            Object(("text", line.Text), ("source", line.Source is null ? Omit : Json(line.Source)))))));
}
