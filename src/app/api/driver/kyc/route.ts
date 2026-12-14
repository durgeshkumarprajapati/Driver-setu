import { NextRequest, NextResponse } from 'next/server';
import {
  listDriverKycDocuments,
  submitDriverKycDocument,
  submitKycDocumentSchema,
} from '@/modules/driver';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { KYC_MAX_FILE_BYTES, KYC_MAX_REQUEST_BYTES } from '@/shared/storage/kyc-file';
import { validateInput } from '@/shared/validation';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };
const UPLOADS_PER_HOUR = 10;

export async function GET() {
  try {
    const session = await requirePermission('kyc:upload_own');
    const documents = await listDriverKycDocuments(session.userId);
    return NextResponse.json({ documents }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}

function tooLarge(): AppError {
  return new AppError('VALIDATION_ERROR', 'The file is larger than 4 MB', 413, {
    code: 'KYC_FILE_TOO_LARGE',
    maxSizeBytes: KYC_MAX_FILE_BYTES,
  });
}

/**
 * multipart/form-data: `file` (JPEG/PNG/PDF, max 4 MB) + `documentType`, `documentNumber`, optional `expiresAt`.
 * The 4 MB cap sits under Vercel's 4.5 MB serverless request-body limit.
 */
export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('kyc:upload_own');
    const limit = await getRateLimiter().consume(
      `driver-kyc-upload:${session.userId}`,
      UPLOADS_PER_HOUR,
      60 * 60_000
    );
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many KYC uploads. Please try again later.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const declaredLength = Number(request.headers.get('content-length') ?? '0');
    if (declaredLength > KYC_MAX_REQUEST_BYTES) throw tooLarge();

    const contentType = request.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Upload the document as multipart/form-data with a "file" field',
        415,
        { code: 'KYC_FILE_REQUIRED' }
      );
    }
    const form = await request.formData().catch(() => null);
    const file = form?.get('file');
    if (!form || !(file instanceof File)) {
      throw new AppError('VALIDATION_ERROR', 'A document file is required', 400, {
        code: 'KYC_FILE_REQUIRED',
      });
    }
    if (file.size > KYC_MAX_FILE_BYTES) throw tooLarge();

    const fields: Record<string, string> = {};
    for (const [name, value] of form.entries()) {
      if (name === 'file') continue;
      if (typeof value !== 'string') continue;
      if (name === 'expiresAt' && value.trim() === '') continue;
      fields[name] = value;
    }
    const parsed = validateInput(submitKycDocumentSchema, fields);

    const bytes = new Uint8Array(await file.arrayBuffer());
    const document = await submitDriverKycDocument(session.userId, parsed, {
      bytes,
      fileName: file.name,
      clientMimeType: file.type,
    });
    return NextResponse.json({ document }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
