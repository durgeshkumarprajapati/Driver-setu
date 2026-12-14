import { NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { listCustomerPayments } from '@/modules/payment';
import { toErrorResponse } from '@/shared/errors';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    const session = await requirePermission('payment:read_own');
    const payments = await listCustomerPayments(session.userId);
    return NextResponse.json({ payments }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
