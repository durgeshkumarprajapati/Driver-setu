import { NextRequest, NextResponse } from 'next/server';
import { setDefaultCustomerSavedLocation } from '@/modules/customer';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ locationId: string }> }
) {
  try {
    const session = await requirePermission('customer:update:self');
    const { locationId } = await context.params;
    const location = await setDefaultCustomerSavedLocation(session.userId, locationId);
    return NextResponse.json({ location }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
