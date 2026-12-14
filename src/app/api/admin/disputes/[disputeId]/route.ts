import { NextRequest, NextResponse } from 'next/server';
import { adminUpdateDisputeSchema, updateAdminDispute } from '@/modules/disputes';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ disputeId: string }> }
) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('dispute:manage_all');
    const limit = await getRateLimiter().consume(`admin-dispute:${session.userId}`, 30, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many dispute updates.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const { disputeId } = await params;
    const body = await request.json().catch(() => null);
    const parsed = validateInput(adminUpdateDisputeSchema, body);
    const dispute = await updateAdminDispute(session.userId, disputeId, parsed);
    return NextResponse.json({ dispute }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
