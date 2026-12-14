import { NextRequest, NextResponse } from 'next/server';
import {
  checkRescheduleFeasibility,
  respondToReschedule,
} from '@/modules/booking/application/reschedule-service';
import { respondRescheduleSchema } from '@/modules/booking/validation/reschedule-schema';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };
type Ctx = { params: Promise<{ requestId: string }> };

function fail(err: unknown) {
  const mapped = toErrorResponse(err);
  return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
}

/** Live conflict check for one pending request (no writes). */
export async function GET(_request: NextRequest, context: Ctx) {
  try {
    const session = await requirePermission('booking:respond_assigned');
    const { requestId } = await context.params;
    const feasibility = await checkRescheduleFeasibility(session.userId, requestId);
    return NextResponse.json({ feasibility }, { status: 200, headers: NO_STORE });
  } catch (err) {
    return fail(err);
  }
}

/** Approve or reject: body { decision: 'APPROVE' | 'REJECT', note? }. */
export async function POST(request: NextRequest, context: Ctx) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('booking:respond_assigned');
    const limit = await getRateLimiter().consume(
      `reschedule-respond:${session.userId}`,
      30,
      60_000
    );
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many requests. Please wait a moment.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const { requestId } = await context.params;
    const body = await request.json().catch(() => null);
    const parsed = validateInput(respondRescheduleSchema, body);
    const correlationId = request.headers.get('x-request-id') ?? crypto.randomUUID();
    const result = await respondToReschedule(session.userId, requestId, parsed, correlationId);
    return NextResponse.json({ request: result }, { status: 200, headers: NO_STORE });
  } catch (err) {
    return fail(err);
  }
}
