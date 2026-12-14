import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { getTripDetailForCustomer } from '@/modules/trip';
import { toErrorResponse } from '@/shared/errors';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(_request: NextRequest, context: { params: Promise<{ tripId: string }> }) {
  try {
    const session = await requirePermission('customer:read:self');
    const { tripId } = await context.params;
    const trip = await getTripDetailForCustomer(tripId, session.userId);
    return NextResponse.json({ trip }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
