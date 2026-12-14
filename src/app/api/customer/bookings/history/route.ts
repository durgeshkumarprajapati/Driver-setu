import { NextRequest, NextResponse } from 'next/server';
import {
  listCustomerBookingHistory,
  parseBookingHistoryQuery,
  pickBookingHistoryParams,
} from '@/modules/booking/application/booking-history-service';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, ValidationError, toErrorResponse } from '@/shared/errors';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(request: NextRequest) {
  try {
    const session = await requirePermission('customer:read:self');
    const limit = await getRateLimiter().consume(`booking-history:${session.userId}`, 120, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many requests.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const sp = request.nextUrl.searchParams;
    const known = new Set(['status', 'from', 'to', 'q', 'page']);
    for (const key of sp.keys()) {
      if (!known.has(key)) throw new ValidationError(`Unknown query parameter: ${key}`);
    }
    const filters = parseBookingHistoryQuery(pickBookingHistoryParams(sp));
    const result = await listCustomerBookingHistory(session.userId, filters);
    return NextResponse.json(result, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
