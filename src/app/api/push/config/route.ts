import { NextResponse } from 'next/server';
import { getPushClientConfig } from '@/modules/notifications';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

/** Returns the VAPID PUBLIC key (never the private key) so the browser can subscribe. */
export async function GET() {
  try {
    await requirePermission('notification:read_own');
    return NextResponse.json(getPushClientConfig(), { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
