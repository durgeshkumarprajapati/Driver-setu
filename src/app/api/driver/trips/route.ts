import { NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { listDriverTrips } from '@/modules/trip';
import { toErrorResponse } from '@/shared/errors';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    const session = await requirePermission('driver:read:self');
    const trips = await listDriverTrips(session.userId);
    return NextResponse.json({ trips }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
