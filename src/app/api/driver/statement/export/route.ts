import { NextRequest, NextResponse } from 'next/server';
import { csvResponseHeaders } from '@/modules/administration/domain/csv';
import {
  buildStatementCsv,
  parseStatementRange,
  statementQuerySchema,
} from '@/modules/driver/domain/statement';
import { getDriverStatementRepo } from '@/modules/driver/infrastructure/driver-statement-repository';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(request: NextRequest) {
  try {
    const session = await requirePermission('driver:read:self');
    const limit = await getRateLimiter().consume(
      `driver-statement-csv:${session.userId}`,
      20,
      60_000
    );
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many requests.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const q = validateInput(
      statementQuerySchema,
      Object.fromEntries(new URL(request.url).searchParams)
    );
    const range = parseStatementRange({ preset: q.period, from: q.from, to: q.to });
    const statement = await getDriverStatementRepo(session.userId, range);
    const csv = buildStatementCsv(statement);
    return new NextResponse(csv, {
      status: 200,
      headers: csvResponseHeaders(`driver-statement-${range.from}-to-${range.to}.csv`),
    });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
