import { NextRequest, NextResponse } from 'next/server';
import {
  getCustomerPreferences,
  updateCustomerPreferences,
  updateCustomerPreferencesSchema,
} from '@/modules/customer';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    const session = await requirePermission('customer:read:self');
    const preferences = await getCustomerPreferences(session.userId);
    return NextResponse.json({ preferences }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const session = await requirePermission('customer:update:self');
    const body = await request.json().catch(() => null);
    const parsed = validateInput(updateCustomerPreferencesSchema, body);
    const preferences = await updateCustomerPreferences(session.userId, parsed);
    return NextResponse.json({ preferences }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
