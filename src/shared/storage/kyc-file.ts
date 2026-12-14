import { createHash, randomUUID } from 'node:crypto';
import { AppError, ValidationError } from '@/shared/errors';

/**
 * Max KYC upload size. Vercel serverless functions reject request bodies over 4.5 MB (HTTP 413), and a
 * multipart body adds some overhead, so the file limit is 4 MB.
 */
export const KYC_MAX_FILE_BYTES = 4 * 1024 * 1024;
/** Upper bound for the whole multipart request (file + small text fields). */
export const KYC_MAX_REQUEST_BYTES = KYC_MAX_FILE_BYTES + 64 * 1024;

export type KycFileMime = 'image/jpeg' | 'image/png' | 'application/pdf';
export interface DetectedFileType {
  mime: KycFileMime;
  ext: 'jpg' | 'png' | 'pdf';
}

const startsWith = (b: Uint8Array, sig: number[]) => sig.every((v, i) => b[i] === v);

/** Detects the real type from the file's leading bytes (JPEG, PNG, PDF only). Null when unsupported. */
export function detectFileType(bytes: Uint8Array): DetectedFileType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { mime: 'image/jpeg', ext: 'jpg' };
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return { mime: 'image/png', ext: 'png' };
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]))
    return { mime: 'application/pdf', ext: 'pdf' };
  return null;
}

/** Removes directory parts and anything outside [A-Za-z0-9._-]. Never returns an empty string. */
export function sanitizeFileName(name: string | null | undefined, fallback = 'document'): string {
  const base = (name ?? '').split(/[\\/]/).pop() ?? '';
  const cleaned = base
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^[._-]+/, '')
    .slice(0, 80);
  return cleaned || fallback;
}

function extOf(name: string): string | null {
  const m = /\.([A-Za-z0-9]{1,10})$/.exec(name);
  return m ? m[1]!.toLowerCase() : null;
}

export interface ValidatedKycFile extends DetectedFileType {
  sizeBytes: number;
  sha256: string;
  safeName: string;
}

export function sha256HexOfBytes(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export type KycFileErrorCode =
  | 'KYC_FILE_REQUIRED'
  | 'KYC_FILE_EMPTY'
  | 'KYC_FILE_TOO_LARGE'
  | 'KYC_FILE_TYPE_UNSUPPORTED'
  | 'KYC_FILE_TYPE_MISMATCH';

function fileError(code: KycFileErrorCode, message: string, status = 400): AppError {
  return new AppError('VALIDATION_ERROR', message, status, {
    code,
    maxSizeBytes: KYC_MAX_FILE_BYTES,
  });
}

/**
 * Validates an uploaded KYC file by content: size, real type by magic bytes, and that neither the client MIME
 * nor the file extension contradicts it (a renamed .exe/.html is rejected).
 */
export function validateKycFile(input: {
  bytes: Uint8Array;
  fileName?: string | null;
  clientMimeType?: string | null;
}): ValidatedKycFile {
  const { bytes } = input;
  if (bytes.byteLength === 0) throw fileError('KYC_FILE_EMPTY', 'The file is empty');
  if (bytes.byteLength > KYC_MAX_FILE_BYTES) {
    throw fileError('KYC_FILE_TOO_LARGE', 'The file is larger than 4 MB', 413);
  }
  const detected = detectFileType(bytes);
  if (!detected) {
    throw fileError('KYC_FILE_TYPE_UNSUPPORTED', 'Only JPEG, PNG or PDF files are allowed');
  }
  const declared = (input.clientMimeType ?? '').trim().toLowerCase();
  if (declared && declared !== 'application/octet-stream' && declared !== detected.mime) {
    throw fileError('KYC_FILE_TYPE_MISMATCH', 'The file content does not match its declared type');
  }
  const safeName = sanitizeFileName(input.fileName);
  const ext = extOf(safeName);
  if (ext) {
    const ok = detected.ext === 'jpg' ? ext === 'jpg' || ext === 'jpeg' : ext === detected.ext;
    if (!ok) {
      throw fileError('KYC_FILE_TYPE_MISMATCH', 'The file extension does not match its content');
    }
  }
  return { ...detected, sizeBytes: bytes.byteLength, sha256: sha256HexOfBytes(bytes), safeName };
}

/** `kyc/<driverProfileId>/<uuid>.<ext>`: random, unguessable, never derived from user input. */
export function buildKycStorageKey(driverProfileId: string, ext: DetectedFileType['ext']): string {
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(driverProfileId)) {
    throw new ValidationError('Invalid driver profile id');
  }
  return `kyc/${driverProfileId}/${randomUUID()}.${ext}`;
}

/** Safe `Content-Disposition: inline` header value (ASCII filename only). */
export function buildInlineContentDisposition(fileName: string): string {
  return `inline; filename="${sanitizeFileName(fileName)}"`;
}

export function extensionForMime(mime: string): string {
  return mime === 'image/png' ? 'png' : mime === 'application/pdf' ? 'pdf' : 'jpg';
}
