import { getDriverProfileIdForUser } from '@/modules/driver/infrastructure/driver-availability-repository';
import {
  insertKycDocumentRow,
  resolveKycExpiry,
  type DriverKycDocumentDto,
} from '@/modules/driver/infrastructure/driver-kyc-repository';
import type { SubmitKycDocumentInput } from '@/modules/driver/validation/kyc-schema';
import { logger } from '@/shared/logger';
import { buildKycStorageKey, validateKycFile } from '@/shared/storage/kyc-file';
import { getPrivateFileStorage } from '@/shared/storage/provider-factory';
import type { PrivateFileStorage } from '@/shared/storage/private-file-storage';

export { listDriverKycDocumentsRepo as listDriverKycDocuments } from '@/modules/driver/infrastructure/driver-kyc-repository';

export interface KycUploadFile {
  bytes: Uint8Array;
  /** Client-supplied name; only used for the extension cross-check, never for the storage key. */
  fileName?: string | null;
  /** Client-supplied MIME; must not contradict the real content. */
  clientMimeType?: string | null;
}

/**
 * Stores the file privately, then records the document row. File first (so a row never points at nothing); if the
 * DB insert fails the stored file is deleted best-effort so no orphan is left behind.
 *
 * Retention: a replacement upload never touches the previous file. The old document row and file stay until an
 * admin decides, so a rejected replacement does not destroy an already-approved document.
 */
export async function submitDriverKycDocument(
  userId: string,
  input: SubmitKycDocumentInput,
  file: KycUploadFile,
  deps: { storage?: PrivateFileStorage } = {}
): Promise<DriverKycDocumentDto> {
  const validated = validateKycFile(file);
  const expiresAt = resolveKycExpiry(input);
  const driverProfileId = await getDriverProfileIdForUser(userId);
  const storage = deps.storage ?? getPrivateFileStorage();
  const storageKey = buildKycStorageKey(driverProfileId, validated.ext);

  await storage.put(storageKey, file.bytes, validated.mime);
  try {
    return await insertKycDocumentRow(
      driverProfileId,
      input,
      {
        storageKey,
        storageProvider: storage.provider,
        sha256: validated.sha256,
        mimeType: validated.mime,
        sizeBytes: validated.sizeBytes,
      },
      expiresAt
    );
  } catch (err) {
    try {
      await storage.delete(storageKey);
    } catch {
      logger.error('KYC upload: could not remove orphaned file after DB failure', {
        provider: storage.provider,
      });
    }
    throw err;
  }
}
