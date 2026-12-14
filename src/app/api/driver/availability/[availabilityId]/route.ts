import { NextRequest, NextResponse } from 'next/server';
import {
  deleteDriverAvailability,
  updateAvailabilitySchema,
  updateDriverAvailability,
} from '@/modules/driver';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ availabilityId: string }> }
) {
  try {
    const session = await requirePermission('driver:availability:manage');
    const { availabilityId } = await context.params;
    const body = await request.json().catch(() => null);
    const parsed = validateInput(updateAvailabilitySchema, body);
    const slot = await updateDriverAvailability(session.userId, availabilityId, parsed);
    return NextResponse.json({ slot }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ availabilityId: string }> }
) {
  try {
    const session = await requirePermission('driver:availability:manage');
    const { availabilityId } = await context.params;
    await deleteDriverAvailability(session.userId, availabilityId);
    return NextResponse.json({ deleted: true }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
