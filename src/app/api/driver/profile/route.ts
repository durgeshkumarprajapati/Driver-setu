import { NextRequest, NextResponse } from 'next/server';
import {
  driverProfileUpdateSchema,
  getDriverProfileDetails,
  updateDriverProfileDetails,
} from '@/modules/driver';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    const session = await requirePermission('driver:read:self');
    const profile = await getDriverProfileDetails(session.userId);
    return NextResponse.json({ profile }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}

export async function PUT(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('driver:update:self');
    const limit = await getRateLimiter().consume(`driver-profile:${session.userId}`, 20, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many profile updates. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const body = await request.json().catch(() => null);
    const parsed = validateInput(driverProfileUpdateSchema, body);
    const profile = await updateDriverProfileDetails(session.userId, parsed);
    return NextResponse.json({ profile }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
