import { NextRequest, NextResponse } from 'next/server';
import { getAdminPricingConfig } from '@/modules/administration';
import { calculateFareCommissionBreakdownPaise } from '@/modules/payment';
import { toErrorResponse } from '@/shared/errors';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(request: NextRequest) {
  try {
    const rawHours = Number(new URL(request.url).searchParams.get('hours') ?? '4');
    const durationHours = Number.isInteger(rawHours) ? Math.min(Math.max(rawHours, 1), 72) : 4;

    const pricing = await getAdminPricingConfig();
    const breakdown = calculateFareCommissionBreakdownPaise({
      hourlyBasePaise: pricing.cityHourlyBasePaise,
      durationHours,
      commissionBps: pricing.platformCommissionBps,
    });

    return NextResponse.json(
      {
        pricing,
        breakdown,
        taxNotice: 'GST and TDS are excluded pending Chartered Accountant confirmation (OBD-03).',
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
