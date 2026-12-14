import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import {
  buildDriverTripCsv,
  buildDriverTripCsvFilename,
  DRIVER_TRIP_EXPORT_ROW_LIMIT,
} from '@/modules/trip/domain/driver-trip-report';
import { listDriverTripReportForExportRepo } from '@/modules/trip/infrastructure/driver-trip-report-repository';
import {
  parseDriverTripExportQuery,
  pickDriverTripParams,
} from '@/modules/trip/validation/driver-trip-report-schema';
import { AppError, ValidationError, toErrorResponse } from '@/shared/errors';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };
const KNOWN = ['from', 'to', 'status', 'payment', 'q'];

export async function GET(request: NextRequest) {
  try {
    const session = await requirePermission('driver:read:self');
    const limit = await getRateLimiter().consume(
      `driver-trip-export:${session.userId}`,
      10,
      60_000
    );
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many exports. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const sp = request.nextUrl.searchParams;
    for (const key of sp.keys()) {
      if (!KNOWN.includes(key)) throw new ValidationError(`Unknown query parameter: ${key}`);
    }
    const filters = parseDriverTripExportQuery(pickDriverTripParams(sp, KNOWN));
    const { rows, truncated } = await listDriverTripReportForExportRepo(session.userId, filters);
    const csv = buildDriverTripCsv(rows);
    const filename = buildDriverTripCsvFilename(filters.from, filters.to);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
        'X-Export-Row-Limit': String(DRIVER_TRIP_EXPORT_ROW_LIMIT),
        'X-Export-Truncated': truncated ? 'true' : 'false',
      },
    });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
