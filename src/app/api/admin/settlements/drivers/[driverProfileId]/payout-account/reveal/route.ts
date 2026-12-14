import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { revealParamsSchema } from '@/modules/payout-workflow/domain/payout-account';
import { revealPayoutAccountRepo } from '@/modules/payout-workflow/infrastructure/payout-account-repository';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

/**
 * Explicit "Reveal bank details" action. POST (not GET) so it cannot be triggered by a link or
 * prefetch; every successful call writes an AdminAuditLog row PAYOUT_ACCOUNT_REVEALED.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ driverProfileId: string }> }
) {
  try {
    assertSameOriginRequest(request);
    const admin = await requirePermission('settlement:manage');
    const limit = await getRateLimiter().consume(
      `admin-account-reveal:${admin.userId}`,
      10,
      60_000
    );
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many reveal requests.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const { driverProfileId } = validateInput(revealParamsSchema, await params);
    const account = await revealPayoutAccountRepo(admin.userId, driverProfileId);
    return NextResponse.json({ account }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
