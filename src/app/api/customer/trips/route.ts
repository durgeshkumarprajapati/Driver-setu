import { NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { listCustomerTrips } from '@/modules/trip';
import { toErrorResponse } from '@/shared/errors';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    const session = await requirePermission('customer:read:self');
    const trips = await listCustomerTrips(session.userId);
    return NextResponse.json({ trips }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
