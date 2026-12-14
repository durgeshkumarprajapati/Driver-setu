import { NextRequest, NextResponse } from 'next/server';
import { cancelBookingSchema, driverCancelBooking } from '@/modules/booking';
import { previewDriverCancel } from '@/modules/booking/infrastructure/booking-policy-repository';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

/** Whether cancelling now would earn a strike (for the confirm dialog). */
export async function GET(_request: Request, context: { params: Promise<{ bookingId: string }> }) {
  try {
    const session = await requirePermission('booking:respond_assigned');
    const { bookingId } = await context.params;
    const preview = await previewDriverCancel(session.userId, bookingId);
    return NextResponse.json({ preview }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}

/** The assigned driver cancels an ACCEPTED booking (full refund; strike when inside the free window). */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ bookingId: string }> }
) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('booking:respond_assigned');
    const { bookingId } = await context.params;
    const body = await request.json().catch(() => ({}));
    const parsed = validateInput(cancelBookingSchema, body ?? {});
    const correlationId = request.headers.get('x-request-id') ?? crypto.randomUUID();
    const booking = await driverCancelBooking(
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
