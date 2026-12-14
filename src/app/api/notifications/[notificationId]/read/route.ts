import { NextRequest, NextResponse } from 'next/server';
import { markNotificationRead } from '@/modules/notifications';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ notificationId: string }> }
) {
  try {
    const session = await requirePermission('notification:read_own');
    const { notificationId } = await params;
    const notification = await markNotificationRead(session.userId, notificationId);
    return NextResponse.json({ notification }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
