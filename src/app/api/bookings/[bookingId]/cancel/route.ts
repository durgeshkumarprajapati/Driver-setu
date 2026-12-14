import { NextRequest, NextResponse } from 'next/server';
import { cancelBookingSchema, customerCancelBooking } from '@/modules/booking';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ bookingId: string }> }
) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('booking:cancel_own');
    const { bookingId } = await context.params;
    const body = await request.json().catch(() => ({}));
    const parsed = validateInput(cancelBookingSchema, body ?? {});
    const correlationId = request.headers.get('x-request-id') ?? crypto.randomUUID();

    const booking = await customerCancelBooking(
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
