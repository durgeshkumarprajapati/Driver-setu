/** Tiny real files for KYC upload tests (valid magic bytes). */
export const PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

export const tinyPng = (): Uint8Array => new Uint8Array(Buffer.from(PNG_1X1_BASE64, 'base64'));

export const tinyJpeg = (): Uint8Array =>
  new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9]);

export const tinyPdf = (): Uint8Array =>
  new Uint8Array(Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'utf8'));

export const pdfUpload = (fileName = 'document.pdf') => ({
  bytes: tinyPdf(),
  fileName,
  clientMimeType: 'application/pdf',
});
export const pngUpload = (fileName = 'document.png') => ({
  bytes: tinyPng(),
  fileName,
  clientMimeType: 'image/png',
});
export const jpegUpload = (fileName = 'document.jpg') => ({
  bytes: tinyJpeg(),
  fileName,
  clientMimeType: 'image/jpeg',
});
