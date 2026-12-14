import { NextResponse } from 'next/server';
import { listDriverPendingReschedules } from '@/modules/booking/application/reschedule-service';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    const session = await requirePermission('booking:respond_assigned');
    const requests = await listDriverPendingReschedules(session.userId);
    return NextResponse.json({ requests }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
