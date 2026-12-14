import { LEGAL_VERSION } from '@/config/legal';
import { NextRequest, NextResponse } from 'next/server';
import { customerRegisterSchema, registerCustomer } from '@/modules/identity';
import { attachSessionCookie, extractRequestMeta } from '@/modules/identity/infrastructure/http';
import {
  effectiveLimit,
  getRateLimiter,
} from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const meta = extractRequestMeta(request);
    const limit = await getRateLimiter().consume(
      `reg-cust:${meta.ipAddress ?? 'unknown'}`,
      effectiveLimit(20),
      60_000
    );
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many registration attempts. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const body = await request.json().catch(() => null);
    const parsed = validateInput(customerRegisterSchema, body);
    const result = await registerCustomer({ ...parsed, acceptedTermsVersion: LEGAL_VERSION }, meta);

    const response = NextResponse.json(
      { user: result.user },
      { status: 201, headers: NO_STORE_HEADERS }
    );
    attachSessionCookie(response, result.session.rawToken, result.session.expiresAt);
    return response;
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
