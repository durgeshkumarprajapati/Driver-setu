import { NextRequest, NextResponse } from 'next/server';
import { listNotificationsQuerySchema, listUserNotifications } from '@/modules/notifications';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(request: NextRequest) {
  try {
    const session = await requirePermission('notification:read_own');
    const url = new URL(request.url);
    const parsed = validateInput(listNotificationsQuerySchema, {
      limit: url.searchParams.get('limit') ?? undefined,
      cursor: url.searchParams.get('cursor') ?? undefined,
      unreadOnly: url.searchParams.get('unreadOnly') ?? undefined,
    });

    const data = await listUserNotifications(session.userId, parsed);
    return NextResponse.json(data, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
