import { NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';
import { buildSystemStatus } from '@/shared/ops/system-status';

export const dynamic = 'force-dynamic';
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

/**
 * Which providers are LIVE vs TEST/unconfigured. Read-only, contains no secret values
 * (only provider names, states and PASS/WARN/FAIL ids). Any signed-in admin (`admin:access`).
 */
export async function GET() {
  try {
    await requirePermission('admin:access');
    return NextResponse.json(
      { status: buildSystemStatus(process.env) },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
