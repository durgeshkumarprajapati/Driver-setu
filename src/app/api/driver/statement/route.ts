import { NextRequest, NextResponse } from 'next/server';
import { parseStatementRange, statementQuerySchema } from '@/modules/driver/domain/statement';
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
    const limit = await getRateLimiter().consume(`driver-statement:${session.userId}`, 60, 60_000);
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
    return NextResponse.json({ statement }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
