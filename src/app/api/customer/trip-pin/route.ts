import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { getCustomerTripPin, regenerateCustomerTripPin } from '@/modules/trip';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';

const NO_STORE = { 'Cache-Control': 'no-store' };

/** The signed-in customer's own fixed trip PIN (never cached). */
export async function GET() {
  try {
    const session = await requirePermission('trip:otp:request');
    const pin = await getCustomerTripPin(session.userId);
    return NextResponse.json({ pin }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}

/** Change the PIN: the old one stops working immediately. */
export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('trip:otp:request');
    const limit = await getRateLimiter().consume(`trip-pin-change:${session.userId}`, 5, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many PIN changes. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const pin = await regenerateCustomerTripPin(session.userId);
    return NextResponse.json({ pin }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
