import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { readKycDocumentFile } from '@/modules/driver/application/driver-kyc-file-service';
import { prisma } from '@/shared/database/prisma';
import { AppError, toErrorResponse } from '@/shared/errors';
import { buildInlineContentDisposition } from '@/shared/storage/kyc-file';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' };

/**
 * Admin views a KYC file. Bytes are streamed through the app (never a redirect to storage), the SHA-256 is verified
 * first, and every successful view writes an AdminAuditLog row.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ documentId: string }> }
) {
  try {
    const admin = await requirePermission('kyc:review_all');
    const limit = await getRateLimiter().consume(`admin-kyc-file:${admin.userId}`, 120, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many document views. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const { documentId } = await params;
    let file;
    try {
      file = await readKycDocumentFile(documentId);
    } catch (err) {
      if (err instanceof AppError && err.details?.code === 'KYC_FILE_INTEGRITY_FAILED') {
        await prisma.adminAuditLog.create({
          data: {
            adminUserId: admin.userId,
            action: 'KYC_DOCUMENT_INTEGRITY_FAILED',
            targetType: 'DriverKycDocument',
            targetId: documentId,
          },
        });
      }
      throw err;
    }

    // Fail closed: no audit row, no bytes.
    await prisma.adminAuditLog.create({
      data: {
        adminUserId: admin.userId,
        action: 'KYC_DOCUMENT_VIEWED',
        targetType: 'DriverKycDocument',
        targetId: documentId,
        metadataJson: {
          driverProfileId: file.driverProfileId,
          documentType: file.documentType,
        },
      },
    });

    return new NextResponse(file.bytes as unknown as BodyInit, {
      status: 200,
      headers: {
        'Content-Type': file.contentType,
        'Content-Length': String(file.bytes.byteLength),
        'Content-Disposition': buildInlineContentDisposition(file.fileName),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
