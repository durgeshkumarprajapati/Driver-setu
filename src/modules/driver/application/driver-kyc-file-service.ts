import { prisma } from '@/shared/database/prisma';
import { AppError, NotFoundError } from '@/shared/errors';
import { logger } from '@/shared/logger';
import { extensionForMime, sha256HexOfBytes } from '@/shared/storage/kyc-file';
import { getPrivateFileStorage } from '@/shared/storage/provider-factory';
import { StorageError, type PrivateFileStorage } from '@/shared/storage/private-file-storage';

export interface KycDocumentFile {
  documentId: string;
  driverProfileId: string;
  documentType: string;
  /** Content type from the DB, never from the stored object. */
  contentType: string;
  fileName: string;
  bytes: Uint8Array;
}

/**
 * Loads a KYC file and verifies its SHA-256 against the DB before returning it.
 * `ownerDriverProfileId` set => ownership enforced (404 for anyone else); omit only for admin callers who
 * already passed `kyc:review_all`.
 */
export async function readKycDocumentFile(
  documentId: string,
  opts: { ownerDriverProfileId?: string; storage?: PrivateFileStorage } = {}
): Promise<KycDocumentFile> {
  const doc = await prisma.driverKycDocument.findUnique({
    where: { id: documentId },
    select: {
      id: true,
      driverProfileId: true,
      documentType: true,
      storageKey: true,
      storageProvider: true,
      sha256: true,
      mimeType: true,
    },
  });
  if (!doc || (opts.ownerDriverProfileId && doc.driverProfileId !== opts.ownerDriverProfileId)) {
    throw new NotFoundError('KYC document not found');
  }
  if (doc.storageProvider === 'none') {
    throw new AppError('NOT_FOUND', 'No file stored (legacy upload). Re-upload required.', 404, {
      code: 'KYC_FILE_LEGACY_NO_FILE',
    });
  }

  const storage = opts.storage ?? getPrivateFileStorage();
  if (storage.provider !== doc.storageProvider) {
    throw new StorageError(
      'NOT_CONFIGURED',
      'This document was stored with a different storage provider than the one configured.'
    );
  }

  let stored: { bytes: Uint8Array };
  try {
    stored = await storage.get(doc.storageKey);
  } catch (err) {
    if (err instanceof StorageError && err.storageCode === 'NOT_FOUND') {
      logger.error('KYC file missing in storage', { documentId: doc.id });
      throw new AppError('NOT_FOUND', 'The stored file is missing. Re-upload required.', 404, {
        code: 'KYC_FILE_MISSING',
      });
    }
    throw err;
  }

  if (!doc.sha256 || sha256HexOfBytes(stored.bytes) !== doc.sha256) {
    logger.error('KYC file failed SHA-256 integrity check', { documentId: doc.id });
    throw new AppError('INTERNAL_ERROR', 'The stored file failed its integrity check.', 500, {
      code: 'KYC_FILE_INTEGRITY_FAILED',
    });
  }

  return {
    documentId: doc.id,
    driverProfileId: doc.driverProfileId,
    documentType: doc.documentType,
    contentType: doc.mimeType,
    fileName: `kyc-${doc.documentType.toLowerCase()}-${doc.id}.${extensionForMime(doc.mimeType)}`,
    bytes: stored.bytes,
  };
}
