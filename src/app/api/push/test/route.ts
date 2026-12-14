import { NextRequest, NextResponse } from 'next/server';
import { sendTestPush } from '@/modules/notifications';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

/** Sends a test push to the caller's own subscribed browsers (to verify the setup end to end). */
export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('notification:read_own');
    const res = await getRateLimiter().consume(`push-test:${session.userId}`, 5, 60_000);
    if (!res.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many test notifications. Please wait.', 429, {
        retryAfterSeconds: res.retryAfterSeconds,
      });
    }
    const result = await sendTestPush(session.userId);
    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
