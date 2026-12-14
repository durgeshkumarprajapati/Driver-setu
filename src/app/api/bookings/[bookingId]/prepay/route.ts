import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { prepareBookingPrepayment } from '@/modules/payment';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * Starts (or resumes) the online prepayment for a booking: creates the Razorpay order server-side and
 * returns what Checkout needs. The amount comes from the configured rate, never from the client.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ bookingId: string }> }
) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('payment:create');
    const limit = await getRateLimiter().consume(`prepay-checkout:${session.userId}`, 20, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many requests. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const { bookingId } = await context.params;
    const checkout = await prepareBookingPrepayment(session.userId, bookingId);
    return NextResponse.json(
      {
        checkout: {
          ...checkout,
          paymentRef: checkout.bookingRef,
          prefill: {
            name: session.fullName,
            contact: session.mobileNumber ?? undefined,
            email: session.email ?? undefined,
          },
        },
      },
      { status: 200, headers: NO_STORE }
    );
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
