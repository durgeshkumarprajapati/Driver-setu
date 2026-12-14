import { NextRequest, NextResponse } from 'next/server';
import { createBookingRequest, createBookingSchema, listCustomerBookings } from '@/modules/booking';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    const session = await requirePermission('customer:read:self');
    const bookings = await listCustomerBookings(session.userId);
    return NextResponse.json({ bookings }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requirePermission('booking:create');
    const limit = await getRateLimiter().consume(`booking-create:${session.userId}`, 15, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many booking requests. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const body = await request.json().catch(() => null);
    const parsed = validateInput(createBookingSchema, body);
    const correlationId = request.headers.get('x-request-id') ?? crypto.randomUUID();
    const booking = await createBookingRequest(session.userId, parsed, correlationId);
    return NextResponse.json({ booking }, { status: 201, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
