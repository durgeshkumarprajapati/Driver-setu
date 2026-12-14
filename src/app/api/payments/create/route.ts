import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { createPaymentForCompletedTrip, createPaymentSchema } from '@/modules/payment';
import { AppError, toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(request: NextRequest) {
  try {
    const session = await requirePermission('payment:create');
    const limit = await getRateLimiter().consume(`pay-create:${session.userId}`, 15, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many payment requests. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const body = await request.json().catch(() => null);
    const parsed = validateInput(createPaymentSchema, body);
    const correlationId = request.headers.get('x-request-id') ?? crypto.randomUUID();
    const payment = await createPaymentForCompletedTrip(session.userId, parsed, correlationId);
    return NextResponse.json({ payment }, { status: 201, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
