import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { verifyCustomerPayment, verifyPaymentSchema } from '@/modules/payment';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ paymentId: string }> }
) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('payment:create');
    const limit = await getRateLimiter().consume(`pay-verify:${session.userId}`, 20, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many verification requests. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const { paymentId } = await context.params;
    const body = await request.json().catch(() => null);
    const parsed = validateInput(verifyPaymentSchema, body);
    const correlationId = request.headers.get('x-request-id') ?? crypto.randomUUID();

    const payment = await verifyCustomerPayment(session.userId, paymentId, parsed, correlationId);
    return NextResponse.json({ payment }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
