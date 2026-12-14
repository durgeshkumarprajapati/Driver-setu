import { NextRequest, NextResponse } from 'next/server';
import {
  completeCustomerOnboarding,
  completeOnboardingSchema,
  getCustomerOnboardingState,
} from '@/modules/customer';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    const session = await requirePermission('customer:read:self');
    const state = await getCustomerOnboardingState(session.userId);
    return NextResponse.json({ onboarding: state }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requirePermission('customer:update:self');
    const limit = await getRateLimiter().consume(`cust-onboarding:${session.userId}`, 15, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many onboarding requests. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const body = await request.json().catch(() => null);
    const parsed = validateInput(completeOnboardingSchema, body);
    const state = await completeCustomerOnboarding(session.userId, parsed);
    return NextResponse.json({ onboarding: state }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
