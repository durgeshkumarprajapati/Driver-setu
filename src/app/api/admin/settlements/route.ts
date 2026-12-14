import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  listDriverPayouts,
  listSettlementDrivers,
} from '@/modules/administration/application/settlement-service';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

const querySchema = z
  .object({ status: z.enum(['PENDING', 'PROCESSING', 'SETTLED', 'FAILED']).optional() })
  .strict();

export async function GET(request: NextRequest) {
  try {
    const admin = await requirePermission('settlement:manage');
    const limit = await getRateLimiter().consume(`admin-settlements:${admin.userId}`, 60, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many requests.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const query = validateInput(querySchema, Object.fromEntries(new URL(request.url).searchParams));
    const [drivers, payouts] = await Promise.all([
      listSettlementDrivers(),
      listDriverPayouts({ take: 100, status: query.status }),
    ]);
    return NextResponse.json({ drivers, payouts }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
