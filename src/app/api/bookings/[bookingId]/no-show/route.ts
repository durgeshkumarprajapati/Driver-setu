import { NextRequest, NextResponse } from 'next/server';
import { noShowReportSchema } from '@/modules/booking/validation/booking-policy-schema';
import {
  getNoShowStatus,
  reportNoShow,
} from '@/modules/booking/infrastructure/booking-policy-repository';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

/** Whether the signed-in party may report a no-show now: { allowed, reasonCode, availableAtISO, ... }. */
export async function GET(_request: Request, context: { params: Promise<{ bookingId: string }> }) {
  try {
    const session = await requirePermission('noshow:report_own');
    const { bookingId } = await context.params;
    const status = await getNoShowStatus(session.userId, bookingId);
    return NextResponse.json(status, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ bookingId: string }> }
) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('noshow:report_own');
    const limit = await getRateLimiter().consume(`no-show-report:${session.userId}`, 10, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many attempts. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const { bookingId } = await context.params;
    const body = await request.json().catch(() => ({}));
    const parsed = validateInput(noShowReportSchema, body ?? {});
    const correlationId = request.headers.get('x-request-id') ?? crypto.randomUUID();
    const outcome = await reportNoShow(session.userId, bookingId, parsed.note, correlationId);
    return NextResponse.json({ outcome }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
