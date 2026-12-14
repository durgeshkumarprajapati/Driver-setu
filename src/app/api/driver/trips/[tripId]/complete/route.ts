import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { completeTrip } from '@/modules/trip';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';

const NO_STORE = { 'Cache-Control': 'no-store' };

/** The assigned driver completes an in-progress trip. No code is required at the end of a trip. */
export async function POST(request: NextRequest, context: { params: Promise<{ tripId: string }> }) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('trip:update_status');
    const limit = await getRateLimiter().consume(`trip-complete:${session.userId}`, 20, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many requests. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const { tripId } = await context.params;
    const correlationId = request.headers.get('x-request-id') ?? crypto.randomUUID();
    const trip = await completeTrip(tripId, session.userId, correlationId);
    return NextResponse.json({ trip }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
