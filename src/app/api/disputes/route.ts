import { NextRequest, NextResponse } from 'next/server';
import { createDisputeSchema, createTripDispute, listMyDisputes } from '@/modules/disputes';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    const session = await requirePermission('dispute:read_own');
    const disputes = await listMyDisputes(session.userId);
    return NextResponse.json({ disputes }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requirePermission('dispute:create_own');
    const limit = await getRateLimiter().consume(`dispute:${session.userId}`, 10, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many dispute submissions. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const body = await request.json().catch(() => null);
    const parsed = validateInput(createDisputeSchema, body);
    const primaryRole = session.roles.includes('DRIVER') ? 'DRIVER' : 'CUSTOMER';
    const dispute = await createTripDispute(session.userId, primaryRole, parsed);
    return NextResponse.json({ dispute }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
