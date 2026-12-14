import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { transitionDriverTripStatus } from '@/modules/trip';
import { toErrorResponse } from '@/shared/errors';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(request: NextRequest, context: { params: Promise<{ tripId: string }> }) {
  try {
    const session = await requirePermission('trip:update_status');
    const { tripId } = await context.params;
    const correlationId = request.headers.get('x-request-id') ?? crypto.randomUUID();
    const trip = await transitionDriverTripStatus(
      tripId,
      session.userId,
      'DRIVER_EN_ROUTE',
      correlationId
    );
    return NextResponse.json({ trip }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
