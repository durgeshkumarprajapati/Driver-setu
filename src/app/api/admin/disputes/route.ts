import { NextRequest, NextResponse } from 'next/server';
import type { DisputeStatus } from '@/generated/prisma/client';
import { listAdminDisputes } from '@/modules/disputes';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(request: NextRequest) {
  try {
    await requirePermission('dispute:manage_all');
    const statusParam = new URL(request.url).searchParams.get('status') as DisputeStatus | null;
    const disputes = await listAdminDisputes(statusParam ?? undefined);
    return NextResponse.json({ disputes }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
