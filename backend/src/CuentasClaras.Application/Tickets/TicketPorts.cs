using CuentasClaras.Domain.Tickets;

namespace CuentasClaras.Application.Tickets;

/// <summary>Dónde va cada franja de una imagen larga (TicketSegment sin la imagen): ya validadas por TicketReadRequest.</summary>
public sealed record TicketSegmentInput(int ImageIndex, int SegmentIndex, int OffsetY, int FullHeight);

/// <summary>
/// Lee el texto de las imágenes de un ticket en este mismo equipo (el TicketReader que tenía Express):
/// una lista de líneas por imagen (o franja), en orden. Las imágenes ya vienen validadas (PNG o JPEG). Si no puede leerlas,
/// lanza una excepción y explica la causa en la consola; ReadTicket la convierte en el 400 de siempre.
/// </summary>
public interface ITicketReader
{
    Task<IReadOnlyList<IReadOnlyList<OcrLine>>> Read(IReadOnlyList<byte[]> images, IReadOnlyList<TicketSegmentInput>? segments,
        CancellationToken cancellationToken = default);
}

/// <summary>SHA-256 en hexadecimal de las partes, una detrás de otra (los textos, en UTF-8 como hash.update de Node).</summary>
public interface IHasher
{
    string Sha256Hex(IReadOnlyList<FingerprintPart> parts);
}
