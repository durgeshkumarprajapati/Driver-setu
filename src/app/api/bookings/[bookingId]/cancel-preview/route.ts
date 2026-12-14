import { NextResponse } from 'next/server';
import { previewCustomerCancel } from '@/modules/booking/infrastructure/booking-policy-repository';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

/** What cancelling this booking right now would cost: { feePaise, refundPaise, free, reasonCode }. */
export async function GET(_request: Request, context: { params: Promise<{ bookingId: string }> }) {
  try {
    const session = await requirePermission('booking:cancel_own');
    const { bookingId } = await context.params;
    const preview = await previewCustomerCancel(session.userId, bookingId);
    return NextResponse.json({ preview }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
