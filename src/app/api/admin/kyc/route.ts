import { NextResponse } from 'next/server';
import { listAdminKycQueue } from '@/modules/administration';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    await requirePermission('kyc:review_all');
    const documents = await listAdminKycQueue();
    return NextResponse.json({ documents }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
