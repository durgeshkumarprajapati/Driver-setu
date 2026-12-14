import { NextRequest, NextResponse } from 'next/server';
import { getBookingByIdForActor } from '@/modules/booking';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ bookingId: string }> }
) {
  try {
    const session = await requirePermission('booking:read_own');
    const { bookingId } = await context.params;
    const booking = await getBookingByIdForActor(bookingId, session.userId);
    return NextResponse.json({ booking }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
