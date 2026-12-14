import { NextRequest, NextResponse } from 'next/server';
import {
  pushSubscriptionSchema,
  pushUnsubscribeSchema,
  removePushSubscription,
  savePushSubscription,
} from '@/modules/notifications';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

async function limit(userId: string) {
  const res = await getRateLimiter().consume(`push-sub:${userId}`, 30, 60_000);
  if (!res.allowed) {
    throw new AppError('VALIDATION_ERROR', 'Too many requests. Please wait.', 429, {
      retryAfterSeconds: res.retryAfterSeconds,
    });
  }
}

/** Save (or refresh) the current browser's push subscription for the signed-in user. */
export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('notification:read_own');
    await limit(session.userId);
    const body = await request.json().catch(() => null);
    const parsed = validateInput(pushSubscriptionSchema, body);
    await savePushSubscription(session.userId, parsed, request.headers.get('user-agent'));
    return NextResponse.json({ subscribed: true }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}

/** Remove the current browser's subscription (only the caller's own can be removed). */
export async function DELETE(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('notification:read_own');
    await limit(session.userId);
    const body = await request.json().catch(() => null);
    const parsed = validateInput(pushUnsubscribeSchema, body);
    await removePushSubscription(session.userId, parsed.endpoint);
    return NextResponse.json({ subscribed: false }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
