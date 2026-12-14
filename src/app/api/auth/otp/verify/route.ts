import { NextRequest, NextResponse } from 'next/server';
import { otpVerifySchema, verifyMobileOtp } from '@/modules/identity';
import { attachSessionCookie, extractRequestMeta } from '@/modules/identity/infrastructure/http';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const meta = extractRequestMeta(request);
    const limit = await getRateLimiter().consume(
      `otp-ver:${meta.ipAddress ?? 'unknown'}`,
      20,
      60_000
    );
    if (!limit.allowed) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Too many OTP verification attempts. Please wait.',
        429,
        {
          retryAfterSeconds: limit.retryAfterSeconds,
        }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = validateInput(otpVerifySchema, body);
    const result = await verifyMobileOtp(parsed, meta);

    const response = NextResponse.json(
      { verified: true, user: result.authResult?.user ?? null },
      { status: 200, headers: NO_STORE_HEADERS }
    );
    if (result.authResult) {
      attachSessionCookie(
        response,
        result.authResult.session.rawToken,
        result.authResult.session.expiresAt
      );
    }
    return response;
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
