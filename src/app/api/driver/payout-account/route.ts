import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { payoutAccountSchema } from '@/modules/payout-workflow/domain/payout-account';
import {
  getOwnPayoutAccountRepo,
  saveOwnPayoutAccountRepo,
} from '@/modules/payout-workflow/infrastructure/payout-account-repository';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

async function limit(userId: string, name: string, max: number) {
  const result = await getRateLimiter().consume(`${name}:${userId}`, max, 60_000);
  if (!result.allowed) {
    throw new AppError('VALIDATION_ERROR', 'Too many requests.', 429, {
      retryAfterSeconds: result.retryAfterSeconds,
    });
  }
}

/** Masked view only: holder name, last 4 digits, IFSC, UPI. The full number is never returned. */
export async function GET() {
  try {
    const session = await requirePermission('payout_account:manage_own');
    await limit(session.userId, 'driver-payout-account-read', 60);
    const account = await getOwnPayoutAccountRepo(session.userId);
    return NextResponse.json({ account }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}

export async function PUT(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('payout_account:manage_own');
    await limit(session.userId, 'driver-payout-account-write', 10);
    const body = await request.json().catch(() => null);
    const input = validateInput(payoutAccountSchema, body);
    const account = await saveOwnPayoutAccountRepo(session.userId, input);
    return NextResponse.json({ account }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
