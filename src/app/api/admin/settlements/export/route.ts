import { NextRequest, NextResponse } from 'next/server';
import {
  exportSettlementCsv,
  settlementExportQuerySchema,
} from '@/modules/administration/application/settlement-service';
import { csvResponseHeaders } from '@/modules/administration/domain/csv';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(request: NextRequest) {
  try {
    const admin = await requirePermission('settlement:manage');
    const limit = await getRateLimiter().consume(`admin-settle-export:${admin.userId}`, 20, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many requests.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const query = validateInput(
      settlementExportQuerySchema,
      Object.fromEntries(new URL(request.url).searchParams)
    );
    const { filename, csv } = await exportSettlementCsv(query);
    return new NextResponse(csv, { status: 200, headers: csvResponseHeaders(filename) });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
