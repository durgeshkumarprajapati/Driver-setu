import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { getTripTrackingForCustomer } from '@/modules/tracking';
import { toErrorResponse } from '@/shared/errors';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(_request: NextRequest, context: { params: Promise<{ tripId: string }> }) {
  try {
    const session = await requirePermission('tracking:view_own');
    const { tripId } = await context.params;
    const tracking = await getTripTrackingForCustomer(tripId, session.userId);
    return NextResponse.json({ tracking }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
