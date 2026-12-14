import { NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { summarizeRefunds } from '@/modules/payment/domain/refund-tracking';
import { listCustomerRefunds } from '@/modules/payment/infrastructure/refund-tracking-repository';
import { toErrorResponse } from '@/shared/errors';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    const session = await requirePermission('customer:read:self');
    const refunds = await listCustomerRefunds(session.userId);
    return NextResponse.json(
      { refunds, summary: summarizeRefunds(refunds) },
      { status: 200, headers: NO_STORE }
    );
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
