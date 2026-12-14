import { NextRequest, NextResponse } from 'next/server';
import { reverseNoShowSchema } from '@/modules/booking/validation/booking-policy-schema';
import { reverseNoShowReport } from '@/modules/booking/infrastructure/booking-policy-repository';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ bookingId: string }> }
) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('policy:manage');
    const { bookingId } = await context.params;
    const body = await request.json().catch(() => null);
    const parsed = validateInput(reverseNoShowSchema, body);
    const result = await reverseNoShowReport(session.userId, bookingId, parsed.reason);
    return NextResponse.json({ result }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
