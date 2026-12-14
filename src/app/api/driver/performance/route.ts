import { NextResponse } from 'next/server';
import { getDriverPerformanceSummary } from '@/modules/driver';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    const session = await requirePermission('driver:read:self');
    const performance = await getDriverPerformanceSummary(session.userId);
    return NextResponse.json({ performance }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
