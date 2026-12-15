/**
 * El OCR de los tickets (ver AGENTS.md): el lector Tesseract y lo que mide las imágenes. Lo usan el worker que lanza
 * .NET (ocrWorker.ts, que se lanza como proceso y no pasa por aquí), el banco de tickets y, mientras exista, Express.
 */

export { createTesseractReader, type OcrReader } from './TesseractTicketReader.ts'
export { IMAGE_LIMITS, imageInfo, type ImageInfo } from './imageInfo.ts'
