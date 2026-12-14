import { NextRequest, NextResponse } from 'next/server';
import { adminModerateReviewSchema, moderateTripReview } from '@/modules/disputes';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ reviewId: string }> }
) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('review:moderate_all');
    const limit = await getRateLimiter().consume(`admin-review:${session.userId}`, 30, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many moderation requests.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const { reviewId } = await params;
    const body = await request.json().catch(() => null);
    const parsed = validateInput(adminModerateReviewSchema, body);
    const review = await moderateTripReview(session.userId, reviewId, parsed);
    return NextResponse.json({ review }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
