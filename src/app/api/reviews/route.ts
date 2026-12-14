import { NextRequest, NextResponse } from 'next/server';
import { createReviewSchema, createTripReview } from '@/modules/disputes';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function POST(request: NextRequest) {
  try {
    const session = await requirePermission('review:create_own');
    const limit = await getRateLimiter().consume(`review:${session.userId}`, 10, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many review requests. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const body = await request.json().catch(() => null);
    const parsed = validateInput(createReviewSchema, body);
    const review = await createTripReview(session.userId, parsed);
    return NextResponse.json({ review }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
