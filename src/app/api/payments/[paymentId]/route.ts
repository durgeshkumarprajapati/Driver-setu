import { NextRequest, NextResponse } from 'next/server';
import { requireAuthenticatedUser } from '@/modules/identity';
import { getPaymentDetailForActor } from '@/modules/payment';
import { assertPermission } from '@/shared/auth';
import { toErrorResponse } from '@/shared/errors';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ paymentId: string }> }
) {
  try {
    const session = await requireAuthenticatedUser();
    const isAdmin = session.roles.includes('ADMIN');
    if (!isAdmin) {
      assertPermission(session.authSession, 'payment:read_own');
    }

    const { paymentId } = await context.params;
    const payment = await getPaymentDetailForActor(paymentId, session.userId, isAdmin);
    return NextResponse.json({ payment }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
