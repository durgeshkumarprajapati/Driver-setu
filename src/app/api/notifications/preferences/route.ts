import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import {
  getNotificationPreferences,
  updateNotificationPreferences,
} from '@/modules/notifications/application/notification-preference-service';
import { updateNotificationPreferencesSchema } from '@/modules/notifications/validation/notification-preferences-schema';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    const session = await requirePermission('notification:manage_own');
    const data = await getNotificationPreferences(session.userId);
    return NextResponse.json(data, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}

export async function PUT(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('notification:manage_own');
    const limit = await getRateLimiter().consume(`notif-prefs:${session.userId}`, 30, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many updates. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const body = await request.json().catch(() => null);
    const parsed = validateInput(updateNotificationPreferencesSchema, body);
    const data = await updateNotificationPreferences(session.userId, parsed);
    return NextResponse.json(data, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
