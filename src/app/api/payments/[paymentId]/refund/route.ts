import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { initiateRefund, refundPaymentSchema } from '@/modules/payment';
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
    const admin = await requirePermission('payment:refund');
    const limit = await getRateLimiter().consume(`admin-refund:${admin.userId}`, 15, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many refund requests.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const { paymentId } = await context.params;
    const body = await request.json().catch(() => null);
    const parsed = validateInput(refundPaymentSchema, body);
    const correlationId = request.headers.get('x-request-id') ?? crypto.randomUUID();

    const payment = await initiateRefund(admin.userId, paymentId, parsed, correlationId);
    return NextResponse.json({ payment }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
