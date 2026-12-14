import { NextRequest, NextResponse } from 'next/server';
import {
  deleteCustomerSavedLocation,
  getCustomerSavedLocation,
  updateCustomerSavedLocation,
  updateSavedLocationSchema,
} from '@/modules/customer';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ locationId: string }> }
) {
  try {
    const session = await requirePermission('customer:read:self');
    const { locationId } = await context.params;
    const location = await getCustomerSavedLocation(session.userId, locationId);
    return NextResponse.json({ location }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ locationId: string }> }
) {
  try {
    const session = await requirePermission('customer:update:self');
    const { locationId } = await context.params;
    const body = await request.json().catch(() => null);
    const parsed = validateInput(updateSavedLocationSchema, body);
    const location = await updateCustomerSavedLocation(session.userId, locationId, parsed);
    return NextResponse.json({ location }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ locationId: string }> }
) {
  try {
    const session = await requirePermission('customer:update:self');
    const { locationId } = await context.params;
    await deleteCustomerSavedLocation(session.userId, locationId);
    return NextResponse.json({ deleted: true }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
