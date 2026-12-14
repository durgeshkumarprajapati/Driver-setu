import type { KycDocumentStatus, KycDocumentType } from '@/generated/prisma/client';
import { getDriverProfileIdForUser } from '@/modules/driver/infrastructure/driver-availability-repository';
import {
  classifyExpiry,
  parseExpiryDate,
  type ExpiryState,
} from '@/modules/driver/domain/document-expiry';
import type { SubmitKycDocumentInput } from '@/modules/driver/validation/kyc-schema';
import { ValidationError } from '@/shared/errors';
import { prisma } from '@/shared/database/prisma';

export interface DriverKycDocumentDto {
  id: string;
  documentType: KycDocumentType;
  documentNumberMasked: string;
  storageKey: string;
  /** 'none' = legacy metadata-only row with no stored file (re-upload required). */
  storageProvider: string;
  /** True when real file bytes are stored and can be previewed. */
  hasFile: boolean;
  mimeType: string;
  sizeBytes: number;
  status: KycDocumentStatus;
  rejectionReason: string | null;
  reviewedAt: string | null;
  /** End of the printed expiry day (IST) as ISO, or null when no expiry is tracked. */
  expiresAt: string | null;
  expiry: ExpiryState;
  createdAt: string;
  updatedAt: string;
}

export function maskDocumentNumber(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (cleaned.length <= 4) {
    return 'XXXX';
  }
  const last4 = cleaned.slice(-4);
  return `${'X'.repeat(Math.min(8, cleaned.length - 4))}-${last4}`;
}

function mapKycDoc(row: {
  id: string;
  documentType: KycDocumentType;
  documentNumberMasked: string;
  storageKey: string;
  storageProvider: string;
  mimeType: string;
  sizeBytes: number;
  status: KycDocumentStatus;
  rejectionReason: string | null;
  reviewedAt: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): DriverKycDocumentDto {
  return {
    id: row.id,
    documentType: row.documentType,
    documentNumberMasked: row.documentNumberMasked,
    storageKey: row.storageKey,
    storageProvider: row.storageProvider,
    hasFile: row.storageProvider !== 'none',
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    status: row.status,
    rejectionReason: row.rejectionReason,
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    expiry: classifyExpiry(row.expiresAt, new Date()),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listDriverKycDocumentsRepo(userId: string): Promise<DriverKycDocumentDto[]> {
  const driverProfileId = await getDriverProfileIdForUser(userId);
  const rows = await prisma.driverKycDocument.findMany({
    where: { driverProfileId },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map(mapKycDoc);
}

/** Parses the optional expiry date; throws a ValidationError when it is invalid or in the past. */
export function resolveKycExpiry(input: SubmitKycDocumentInput): Date | null {
  if (!input.expiresAt) return null;
  const parsed = parseExpiryDate(input.expiresAt, new Date());
  if (!parsed.ok) throw new ValidationError('Expiry date is invalid or in the past');
  return parsed.expiresAt;
}

export interface StoredKycFile {
  storageKey: string;
  storageProvider: string;
  sha256: string;
  mimeType: string;
  sizeBytes: number;
}

/** Inserts the document row for an already-stored file. The caller removes the file if this throws. */
export async function insertKycDocumentRow(
  driverProfileId: string,
  input: SubmitKycDocumentInput,
  stored: StoredKycFile,
  expiresAt: Date | null
): Promise<DriverKycDocumentDto> {
  const documentNumberMasked = maskDocumentNumber(input.documentNumber);

  const created = await prisma.$transaction(async (tx) => {
    const doc = await tx.driverKycDocument.create({
      data: {
        driverProfileId,
        documentType: input.documentType,
        documentNumberMasked,
        storageKey: stored.storageKey,
        storageProvider: stored.storageProvider,
        sha256: stored.sha256,
        mimeType: stored.mimeType,
        sizeBytes: stored.sizeBytes,
        status: 'PENDING',
        expiresAt,
      },
    });

    // Submitting KYC moves REGISTERED -> KYC_PENDING (never auto-approves!)
    await tx.driverProfile.updateMany({
      where: { id: driverProfileId, onboardingStatus: 'REGISTERED' },
      data: { onboardingStatus: 'KYC_PENDING' },
    });

    return doc;
  });

  return mapKycDoc(created);
}
