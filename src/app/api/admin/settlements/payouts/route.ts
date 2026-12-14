import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  createDriverPayout,
  listDriverPayouts,
} from '@/modules/administration/application/settlement-service';
import { createPayoutSchema } from '@/modules/administration/domain/settlement';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

const statusQuerySchema = z
  .object({ status: z.enum(['PENDING', 'PROCESSING', 'SETTLED', 'FAILED']).optional() })
  .strict();

export async function GET(request: NextRequest) {
  try {
    await requirePermission('settlement:manage');
    const query = validateInput(
      statusQuerySchema,
      Object.fromEntries(new URL(request.url).searchParams)
    );
    const payouts = await listDriverPayouts({ take: 100, status: query.status });
    return NextResponse.json({ payouts }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}

export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const admin = await requirePermission('settlement:manage');
    const limit = await getRateLimiter().consume(`admin-payout-create:${admin.userId}`, 30, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many payout requests.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const body = await request.json().catch(() => null);
    const input = validateInput(createPayoutSchema, body);
    const { payout, replayed } = await createDriverPayout(admin.userId, input);
    return NextResponse.json(
      { payout, replayed },
      { status: replayed ? 200 : 201, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
