import { NextRequest, NextResponse } from 'next/server';
import { driverRejectBooking, rejectBookingSchema } from '@/modules/booking';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ bookingId: string }> }
) {
  try {
    const session = await requirePermission('booking:respond_assigned');
    const { bookingId } = await context.params;
    const body = await request.json().catch(() => ({}));
    const parsed = validateInput(rejectBookingSchema, body ?? {});
    const correlationId = request.headers.get('x-request-id') ?? crypto.randomUUID();

    const booking = await driverRejectBooking(
      session.userId,
      bookingId,
      parsed.reason,
      correlationId
    );
    return NextResponse.json({ booking }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
