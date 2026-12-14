import { AppError } from '@/shared/errors';

/**
 * Private (never publicly addressable) object storage for sensitive files such as KYC documents.
 * Bytes only ever flow through the server; no provider hands out public or presigned URLs.
 */
export interface PrivateFileStorage {
  /** Provider id persisted in DB rows (e.g. DriverKycDocument.storageProvider). */
  readonly provider: string;
  /** Stores a NEW object. Never overwrites: an existing key raises ALREADY_EXISTS. */
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** Reads an object. Raises NOT_FOUND when missing. */
  get(key: string): Promise<{ bytes: Uint8Array; contentType: string }>;
  /** Deletes an object. Deleting a missing object is not an error. */
  delete(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
}

export type StorageErrorCode =
  | 'NOT_FOUND'
  | 'ALREADY_EXISTS'
  | 'NOT_CONFIGURED'
  | 'NOT_IMPLEMENTED'
  | 'REFUSED'
  | 'INVALID_KEY'
  | 'UPSTREAM';

/** Typed storage failure. Messages never contain credentials or object keys. */
export class StorageError extends AppError {
  public readonly storageCode: StorageErrorCode;

  constructor(storageCode: StorageErrorCode, message: string, details?: Record<string, unknown>) {
    super(
      storageCode === 'NOT_FOUND' ? 'NOT_FOUND' : 'INTERNAL_ERROR',
      message,
      storageCode === 'NOT_FOUND' ? 404 : 500,
      {
        storageCode,
        ...details,
      }
    );
    this.name = 'StorageError';
    this.storageCode = storageCode;
  }
}

const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.\-/]*$/;

/** Object keys are server-generated; still reject anything that could escape a prefix or directory. */
export function assertValidStorageKey(key: string): void {
  if (
    typeof key !== 'string' ||
    key.length === 0 ||
    key.length > 300 ||
    !KEY_PATTERN.test(key) ||
    key.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')
  ) {
    throw new StorageError('INVALID_KEY', 'Invalid storage object key');
  }
}
