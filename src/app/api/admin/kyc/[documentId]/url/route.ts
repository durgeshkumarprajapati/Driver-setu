import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { prisma } from '@/shared/database/prisma';
import { AppError, NotFoundError, toErrorResponse } from '@/shared/errors';
import { createPrivateSignedObjectUrl } from '@/shared/storage';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ documentId: string }> }
) {
  try {
    const admin = await requirePermission('kyc:review_all');
    const limit = await getRateLimiter().consume(`admin-kyc-url:${admin.userId}`, 60, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many KYC document URL requests.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const { documentId } = await params;
    const doc = await prisma.driverKycDocument.findUnique({
      where: { id: documentId },
      select: { id: true, storageKey: true },
    });
    if (!doc) {
      throw new NotFoundError('KYC document not found');
    }

    const signed = createPrivateSignedObjectUrl({
      method: 'GET',
      storageKey: doc.storageKey,
    });

    return NextResponse.json(
      {
        documentId: doc.id,
        downloadUrl: signed.url,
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
