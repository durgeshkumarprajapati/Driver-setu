import { NextRequest, NextResponse } from 'next/server';
import { getEligibleDriverProfile } from '@/modules/discovery';
import { toErrorResponse } from '@/shared/errors';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ driverId: string }> }
) {
  try {
    const { driverId } = await context.params;
    const driver = await getEligibleDriverProfile(driverId);
    return NextResponse.json({ driver }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }
}
