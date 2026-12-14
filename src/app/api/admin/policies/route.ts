import { NextRequest, NextResponse } from 'next/server';
import { updateBookingPolicySchema } from '@/modules/booking/validation/booking-policy-schema';
import {
  getBookingPolicyDto,
  updateBookingPolicySettings,
} from '@/modules/booking/infrastructure/booking-policy-settings';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    await requirePermission('policy:manage');
    const policy = await getBookingPolicyDto();
    return NextResponse.json({ policy }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}

export async function PUT(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('policy:manage');
    const limit = await getRateLimiter().consume(`admin-policy:${session.userId}`, 20, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many policy updates. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const body = await request.json().catch(() => null);
    const parsed = validateInput(updateBookingPolicySchema, body);
    const policy = await updateBookingPolicySettings(session.userId, parsed);
    return NextResponse.json({ policy }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
