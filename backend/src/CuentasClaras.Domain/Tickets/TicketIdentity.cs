using System.Text;
using System.Text.RegularExpressions;
using CuentasClaras.Domain.Common;

namespace CuentasClaras.Domain.Tickets;

/// <summary>Una parte de lo que se resume en una huella: un texto (que el Hasher pasa a UTF-8, como hash.update de Node) o unos bytes.</summary>
public sealed record FingerprintPart(string? Text, byte[]? Bytes);

/// <summary>
/// El origen de una lectura (server/modules/tickets/domain/ticketIdentity.ts de Express): el texto pegado
/// o las imágenes de los que sale la huella (SHA-256) con la que Compras no registra dos veces la misma
/// compra (purchases.source_fingerprint). No cambies estos textos: las huellas ya guardadas dejarían de
/// coincidir (hay dos golden en el corpus de tickets).
/// </summary>
public static class TicketIdentity
{
    private static readonly Regex Spaces = JsRegex.Create(@"\s+");

    /// <summary>pastedTextSource: el mismo texto con otros espacios o saltos de línea es el mismo ticket (NFC y los espacios de JavaScript).</summary>
    public static string PastedTextSource(string text) => JsText.Trim(Spaces.Replace(JsText.Normalize(text, NormalizationForm.FormC), " "));

    /// <summary>imagesSource: cada imagen, con su tamaño delante, byte a byte y en orden.</summary>
    public static IReadOnlyList<FingerprintPart> ImagesSource(IReadOnlyList<byte[]> images) =>
        [.. images.SelectMany(image => new[] { new FingerprintPart(JsNumber.ToString(image.Length), null), new FingerprintPart(null, image) })];
}
