import { NextRequest, NextResponse } from 'next/server';
import {
  previewBulkPayouts,
  runBulkPayouts,
} from '@/modules/payout-workflow/application/bulk-payout-service';
import { bulkRunSchema } from '@/modules/payout-workflow/domain/bulk-run';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

/** Preview: which drivers a bulk run would pay and how much. Writes nothing. */
export async function GET() {
  try {
    const admin = await requirePermission('settlement:manage');
    const limit = await getRateLimiter().consume(`admin-bulk-preview:${admin.userId}`, 30, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many requests.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const preview = await previewBulkPayouts();
    return NextResponse.json({ preview }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}

/** Confirm: creates a payout for each driver id from the preview (deterministic same-day keys). */
export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const admin = await requirePermission('settlement:manage');
    const limit = await getRateLimiter().consume(`admin-bulk-run:${admin.userId}`, 5, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many bulk payout requests.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const body = await request.json().catch(() => null);
    const input = validateInput(bulkRunSchema, body);
    const result = await runBulkPayouts(admin.userId, input.driverProfileIds);
    return NextResponse.json({ result }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
