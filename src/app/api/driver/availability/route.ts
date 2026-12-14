import { NextRequest, NextResponse } from 'next/server';
import {
  createAvailabilitySchema,
  createDriverAvailability,
  listDriverAvailability,
} from '@/modules/driver';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    const session = await requirePermission('driver:availability:manage');
    const availability = await listDriverAvailability(session.userId);
    return NextResponse.json({ availability }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requirePermission('driver:availability:manage');
    const body = await request.json().catch(() => null);
    const parsed = validateInput(createAvailabilitySchema, body);
    const slot = await createDriverAvailability(session.userId, parsed);
    return NextResponse.json({ slot }, { status: 201, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
