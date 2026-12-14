import { NextRequest, NextResponse } from 'next/server';
import {
  analyticsQuerySchema,
  getAnalyticsReport,
} from '@/modules/administration/application/analytics-service';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(request: NextRequest) {
  try {
    const admin = await requirePermission('analytics:read');
    const limit = await getRateLimiter().consume(`admin-analytics:${admin.userId}`, 60, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many requests.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const query = validateInput(
      analyticsQuerySchema,
      Object.fromEntries(new URL(request.url).searchParams)
    );
    const report = await getAnalyticsReport(query);
    return NextResponse.json({ report }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
