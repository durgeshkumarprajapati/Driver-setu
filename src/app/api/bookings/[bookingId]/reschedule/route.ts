import { NextRequest, NextResponse } from 'next/server';
import {
  cancelPendingReschedule,
  getRescheduleState,
  requestReschedule,
} from '@/modules/booking/application/reschedule-service';
import { createRescheduleSchema } from '@/modules/booking/validation/reschedule-schema';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };
type Ctx = { params: Promise<{ bookingId: string }> };

function fail(err: unknown) {
  const mapped = toErrorResponse(err);
  return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
}

export async function GET(_request: NextRequest, context: Ctx) {
  try {
    const session = await requirePermission('booking:reschedule_own');
    const { bookingId } = await context.params;
    const state = await getRescheduleState(session.userId, bookingId);
    return NextResponse.json({ state }, { status: 200, headers: NO_STORE });
  } catch (err) {
    return fail(err);
  }
}

export async function POST(request: NextRequest, context: Ctx) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('booking:reschedule_own');
    const limit = await getRateLimiter().consume(`reschedule:${session.userId}`, 10, 60_000);
    if (!limit.allowed) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Too many reschedule attempts. Please wait a moment.',
        429,
        {
          retryAfterSeconds: limit.retryAfterSeconds,
        }
      );
    }
    const { bookingId } = await context.params;
    const body = await request.json().catch(() => null);
    const parsed = validateInput(createRescheduleSchema, body);
    const correlationId = request.headers.get('x-request-id') ?? crypto.randomUUID();
    const result = await requestReschedule(session.userId, bookingId, parsed, correlationId);
    const state = await getRescheduleState(session.userId, bookingId);
    return NextResponse.json({ ...result, state }, { status: 201, headers: NO_STORE });
  } catch (err) {
    return fail(err);
  }
}

export async function DELETE(request: NextRequest, context: Ctx) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('booking:reschedule_own');
    const { bookingId } = await context.params;
    const correlationId = request.headers.get('x-request-id') ?? crypto.randomUUID();
    const cancelled = await cancelPendingReschedule(session.userId, bookingId, correlationId);
    const state = await getRescheduleState(session.userId, bookingId);
    return NextResponse.json({ request: cancelled, state }, { status: 200, headers: NO_STORE });
  } catch (err) {
    return fail(err);
  }
}
