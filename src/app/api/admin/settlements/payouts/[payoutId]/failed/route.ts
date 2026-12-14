import { NextRequest, NextResponse } from 'next/server';
import { markDriverPayoutFailed } from '@/modules/administration/application/settlement-service';
import { markPayoutFailedSchema } from '@/modules/administration/domain/settlement';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ payoutId: string }> }
) {
  try {
    assertSameOriginRequest(request);
    const admin = await requirePermission('settlement:manage');
    const limit = await getRateLimiter().consume(`admin-payout-failed:${admin.userId}`, 30, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many payout requests.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const { payoutId } = await params;
    const body = await request.json().catch(() => null);
    const input = validateInput(markPayoutFailedSchema, body);
    const payout = await markDriverPayoutFailed(admin.userId, payoutId, input);
    return NextResponse.json({ payout }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
