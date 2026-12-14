import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePermission } from '@/modules/identity';
import { getDriverProfileIdForUser } from '@/modules/driver/infrastructure/driver-availability-repository';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import {
  ALLOWED_DOCUMENT_MIME_TYPES,
  buildPrivateStorageKey,
  createPrivateSignedObjectUrl,
  MAX_DOCUMENT_SIZE_BYTES,
  validatePrivateDocumentUpload,
} from '@/shared/storage';
import { validateInput } from '@/shared/validation';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

const requestUploadUrlSchema = z
  .object({
    documentType: z.enum(['DRIVING_LICENSE', 'IDENTITY_PROOF', 'POLICE_CLEARANCE']),
    mimeType: z.enum(ALLOWED_DOCUMENT_MIME_TYPES),
    sizeBytes: z.number().int().min(1).max(MAX_DOCUMENT_SIZE_BYTES),
    fileExtension: z.string().trim().min(2).max(10),
  })
  .strict();

export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('kyc:upload_own');
    const limit = await getRateLimiter().consume(`kyc-upload-url:${session.userId}`, 20, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many upload URL requests. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const body = await request.json().catch(() => null);
    const parsed = validateInput(requestUploadUrlSchema, body);
    validatePrivateDocumentUpload({ mimeType: parsed.mimeType, sizeBytes: parsed.sizeBytes });

    const driverProfileId = await getDriverProfileIdForUser(session.userId);
    const storageKey = buildPrivateStorageKey(
      driverProfileId,
      parsed.documentType,
      parsed.fileExtension
    );

    const signed = createPrivateSignedObjectUrl({
      method: 'PUT',
      storageKey,
      contentType: parsed.mimeType,
    });

    return NextResponse.json(
      {
        storageKey,
        uploadUrl: signed.url,
        provider: signed.provider,
        expiresInSeconds: signed.expiresInSeconds,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
