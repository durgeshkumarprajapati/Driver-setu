import { NextResponse } from 'next/server';
import { getCustomerBookingDetail } from '@/modules/booking/application/booking-history-service';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(_request: Request, ctx: { params: Promise<{ bookingId: string }> }) {
  try {
    const session = await requirePermission('customer:read:self');
    const { bookingId } = await ctx.params;
    const detail = await getCustomerBookingDetail(session.userId, bookingId);
    return NextResponse.json({ detail }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
