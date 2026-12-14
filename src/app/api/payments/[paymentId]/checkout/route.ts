import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { prepareOnlineCheckout } from '@/modules/payment';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * Starts an online payment attempt: ensures a Razorpay order exists for this unpaid payment and returns
 * what Razorpay Checkout needs (public key id + order id). The amount is never taken from the client.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ paymentId: string }> }
) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('payment:create');
    const limit = await getRateLimiter().consume(`pay-checkout:${session.userId}`, 20, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many requests. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const { paymentId } = await context.params;
    const correlationId = request.headers.get('x-request-id') ?? crypto.randomUUID();
    const checkout = await prepareOnlineCheckout(session.userId, paymentId, correlationId);
    return NextResponse.json(
      {
        checkout: {
          ...checkout,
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
