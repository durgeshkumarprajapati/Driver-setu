import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { getDriverTripReportRepo } from '@/modules/trip/infrastructure/driver-trip-report-repository';
import {
  parseDriverTripReportQuery,
  pickDriverTripParams,
} from '@/modules/trip/validation/driver-trip-report-schema';
import { AppError, ValidationError, toErrorResponse } from '@/shared/errors';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };
const KNOWN = ['from', 'to', 'status', 'payment', 'q', 'page', 'pageSize'];

export async function GET(request: NextRequest) {
  try {
    const session = await requirePermission('driver:read:self');
    const limit = await getRateLimiter().consume(
      `driver-trip-report:${session.userId}`,
      60,
      60_000
    );
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many requests.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const sp = request.nextUrl.searchParams;
    for (const key of sp.keys()) {
      if (!KNOWN.includes(key)) throw new ValidationError(`Unknown query parameter: ${key}`);
    }
    const q = parseDriverTripReportQuery(pickDriverTripParams(sp, KNOWN));
    const { page, pageSize, ...filters } = q;
    const report = await getDriverTripReportRepo(session.userId, filters, { page, pageSize });
    return NextResponse.json(report, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
