import { NextRequest, NextResponse } from 'next/server';
import { listUnifiedAuditLogs } from '@/modules/administration';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(request: NextRequest) {
  try {
    await requirePermission('audit:read_all');
    const sp = new URL(request.url).searchParams;
    const rawLimit = Number(sp.get('limit') ?? '50');
    const limit = Number.isFinite(rawLimit) ? rawLimit : 50;
    const cursor = sp.get('cursor') ?? undefined;

    const data = await listUnifiedAuditLogs({ limit, cursor });
    return NextResponse.json(data, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
