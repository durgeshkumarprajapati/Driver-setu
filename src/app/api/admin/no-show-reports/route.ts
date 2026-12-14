import { NextResponse } from 'next/server';
import {
  listDriversWithStrikes,
  listNoShowReports,
} from '@/modules/booking/infrastructure/booking-policy-admin-repository';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    await requirePermission('policy:manage');
    const [reports, strikes] = await Promise.all([listNoShowReports(), listDriversWithStrikes()]);
    return NextResponse.json({ reports, strikes }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
