import { NextRequest, NextResponse } from 'next/server';
import {
  createCustomerSavedLocation,
  createSavedLocationSchema,
  listCustomerSavedLocations,
} from '@/modules/customer';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    const session = await requirePermission('customer:read:self');
    const locations = await listCustomerSavedLocations(session.userId);
    return NextResponse.json({ locations }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requirePermission('customer:update:self');
    const limit = await getRateLimiter().consume(`cust-loc:${session.userId}`, 30, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many location updates. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const body = await request.json().catch(() => null);
    const parsed = validateInput(createSavedLocationSchema, body);
    const location = await createCustomerSavedLocation(session.userId, parsed);
    return NextResponse.json({ location }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
