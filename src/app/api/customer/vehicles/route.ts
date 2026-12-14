import { NextRequest, NextResponse } from 'next/server';
import {
  createCustomerVehicle,
  createVehicleSchema,
  listCustomerVehicles,
} from '@/modules/vehicle';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    const session = await requirePermission('vehicle:manage_own');
    const vehicles = await listCustomerVehicles(session.userId);
    return NextResponse.json({ vehicles }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requirePermission('vehicle:manage_own');
    const limit = await getRateLimiter().consume(`cust-vehicle:${session.userId}`, 20, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many vehicle requests. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const body = await request.json().catch(() => null);
    const parsed = validateInput(createVehicleSchema, body);
    const vehicle = await createCustomerVehicle(session.userId, parsed);
    return NextResponse.json({ vehicle }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
