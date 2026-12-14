import { NextRequest, NextResponse } from 'next/server';
import { driverAcceptBooking } from '@/modules/booking';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ bookingId: string }> }
) {
  try {
    const session = await requirePermission('booking:respond_assigned');
    const { bookingId } = await context.params;
    const correlationId = request.headers.get('x-request-id') ?? crypto.randomUUID();
    const booking = await driverAcceptBooking(session.userId, bookingId, correlationId);
    return NextResponse.json({ booking }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
