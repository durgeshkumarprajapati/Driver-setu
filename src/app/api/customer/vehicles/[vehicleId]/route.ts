import { NextRequest, NextResponse } from 'next/server';
import {
  deleteCustomerVehicle,
  updateCustomerVehicle,
  updateVehicleSchema,
} from '@/modules/vehicle';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ vehicleId: string }> }
) {
  try {
    const session = await requirePermission('vehicle:manage_own');
    const limit = await getRateLimiter().consume(`cust-vehicle-edit:${session.userId}`, 30, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many vehicle updates. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const { vehicleId } = await params;
    const body = await request.json().catch(() => null);
    const parsed = validateInput(updateVehicleSchema, body);
    const vehicle = await updateCustomerVehicle(session.userId, vehicleId, parsed);
    return NextResponse.json({ vehicle }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ vehicleId: string }> }
) {
  try {
    const session = await requirePermission('vehicle:manage_own');
    const limit = await getRateLimiter().consume(`cust-vehicle-del:${session.userId}`, 20, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many vehicle deletions. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const { vehicleId } = await params;
    await deleteCustomerVehicle(session.userId, vehicleId);
    return NextResponse.json({ deleted: true }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
