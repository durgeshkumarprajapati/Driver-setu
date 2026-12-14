import { NextResponse } from 'next/server';
import { markAllNotificationsRead } from '@/modules/notifications';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function POST() {
  try {
    const session = await requirePermission('notification:read_own');
    const updatedCount = await markAllNotificationsRead(session.userId);
    return NextResponse.json({ updatedCount }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
