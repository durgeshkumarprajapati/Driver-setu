import { NextRequest, NextResponse } from 'next/server';
import { reviewKycDocument, reviewKycSchema } from '@/modules/administration';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ documentId: string }> }
) {
  try {
    const session = await requirePermission('kyc:review_all');
    const limit = await getRateLimiter().consume(`admin-kyc-review:${session.userId}`, 40, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many review actions. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const { documentId } = await params;
    const body = await request.json().catch(() => null);
    const parsed = validateInput(reviewKycSchema, body);
    const document = await reviewKycDocument(session.userId, documentId, parsed);
    return NextResponse.json({ document }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
