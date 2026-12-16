using System.Text.Json;
using CuentasClaras.Application.Common;
using CuentasClaras.Domain.Tickets;

namespace CuentasClaras.Application.Tickets;

/// <summary>
/// Leer un ticket para Compras sin guardar nada: el texto (con OCR local si son imágenes) y la huella de su origen, con la
/// que Compras no registra dos veces la misma compra. Sin transacción ni bloqueo: el OCR tarda segundos. El total nunca
/// decide un importe: lo hace TicketParser. Si el OCR falla, un 400 que lo explica.
/// </summary>
public sealed class ReadTicket(ITicketReader reader, IHasher hasher, IIdGenerator ids)
{
    /// <summary>
    /// POST /api/compras/leer, con sesión: el cuerpo se valida entero antes de leer nada (TicketReadRequest). Hasta una
    /// cabecera sola permite completar el pago.
    /// </summary>
    public async Task<TicketDraftView> Preview(JsonElement body, CancellationToken cancellationToken)
    {
        var (ticket, fingerprint) = await Parse(TicketReadRequest.Read(body).Source, cancellationToken);
        return new TicketDraftView(ParsedTicketView.From(ticket), new Dictionary<string, object>(), null, null, fingerprint, ids.NewId());
    }

    private async Task<(ParsedTicket Ticket, string Fingerprint)> Parse(TicketReadSource source, CancellationToken cancellationToken)
    {
        IReadOnlyList<IReadOnlyList<OcrLine>> pages;
        string sourceFingerprint;
        if (source.Text is { } text)
        {
            pages = [TicketParser.LinesFromText(text)];
            sourceFingerprint = hasher.Sha256Hex([new FingerprintPart(TicketIdentity.PastedTextSource(text), null)]);
        }
        else
        {
            sourceFingerprint = hasher.Sha256Hex(TicketIdentity.ImagesSource(source.Images));
            try
            {
                pages = await reader.Read(source.Images, source.Segments, cancellationToken);
            }
            catch (Exception error) when (!(error is OperationCanceledException && cancellationToken.IsCancellationRequested))
            {
                // El lector ya ha explicado la causa en la consola.
                throw new AppError("VALIDATION", "No se ha podido leer la imagen. Prueba con otra captura más nítida.");
            }
        }

        return (TicketParser.ParseTicket(pages), sourceFingerprint);
    }
}
