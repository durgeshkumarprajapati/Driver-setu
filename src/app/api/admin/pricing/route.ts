import { NextRequest, NextResponse } from 'next/server';
import {
  getAdminPricingConfig,
  updateAdminPricingConfig,
  updatePricingConfigSchema,
} from '@/modules/administration';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    await requirePermission('pricing:configure');
    const pricing = await getAdminPricingConfig();
    return NextResponse.json({ pricing }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const session = await requirePermission('pricing:configure');
    const limit = await getRateLimiter().consume(`admin-pricing:${session.userId}`, 20, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many pricing updates. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const body = await request.json().catch(() => null);
    const parsed = validateInput(updatePricingConfigSchema, body);
    const pricing = await updateAdminPricingConfig(session.userId, parsed);
    return NextResponse.json({ pricing }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
