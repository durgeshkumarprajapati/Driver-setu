import { NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    const session = await requirePermission('identity:read:self');
    return NextResponse.json(
      {
        user: {
          id: session.userId,
          fullName: session.fullName,
          email: session.email,
          mobileNumber: session.mobileNumber,
          status: session.status,
          preferredLocale: session.preferredLocale,
          roles: session.roles,
        },
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
