import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { verifyTripOtpSchema, verifyTripStartPin } from '@/modules/trip';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(request: NextRequest, context: { params: Promise<{ tripId: string }> }) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('trip:otp:verify');
    const { tripId } = await context.params;

    const limit = await getRateLimiter().consume(
      `trip-otp-ver:${session.userId}:${tripId}`,
      10,
      60_000
    );
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many verification attempts. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const body = await request.json().catch(() => null);
    const parsed = validateInput(verifyTripOtpSchema, body);
    const correlationId = request.headers.get('x-request-id') ?? crypto.randomUUID();

    // The customer's fixed trip PIN starts the trip (no per-trip code is generated)
    const trip = await verifyTripStartPin(tripId, session.userId, parsed.code, correlationId);
    return NextResponse.json({ trip }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
