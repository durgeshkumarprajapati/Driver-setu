import { NextResponse } from 'next/server';
import { listDriverBookings } from '@/modules/booking';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    const session = await requirePermission('booking:respond_assigned');
    const bookings = await listDriverBookings(session.userId);
    return NextResponse.json({ bookings }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
