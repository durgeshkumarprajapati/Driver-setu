import { NextRequest, NextResponse } from 'next/server';
import {
  calendarRangeSchema,
  getDriverCalendar,
  parseRangeBound,
} from '@/modules/driver/application/driver-calendar-service';
import { requirePermission } from '@/modules/identity';
import { ValidationError, toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(request: NextRequest) {
  try {
    const session = await requirePermission('driver:availability:manage');
    const params = request.nextUrl.searchParams;
    const parsed = validateInput(calendarRangeSchema, {
      from: params.get('from') ?? '',
      to: params.get('to') ?? '',
    });
    const from = parseRangeBound(parsed.from);
    const to = parseRangeBound(parsed.to);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      throw new ValidationError('from and to must be ISO dates');
    }
    const calendar = await getDriverCalendar(session.userId, from, to);
    return NextResponse.json({ calendar }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
