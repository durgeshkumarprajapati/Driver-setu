import { NextRequest, NextResponse } from 'next/server';
import { discoveryQuerySchema, searchEligibleDrivers } from '@/modules/discovery';
import { toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const raw = {
      city: sp.get('city') ?? undefined,
      language: sp.get('language') ?? undefined,
      transmission: sp.get('transmission') ?? undefined,
      minExperienceYears: sp.get('minExperienceYears') ?? undefined,
      startAt: sp.get('startAt') ?? undefined,
      endAt: sp.get('endAt') ?? undefined,
      page: sp.get('page') ?? undefined,
      pageSize: sp.get('pageSize') ?? undefined,
    };

    const parsed = validateInput(discoveryQuerySchema, raw);
    const result = await searchEligibleDrivers(parsed);
    return NextResponse.json(result, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }
}
