import { NextRequest, NextResponse } from 'next/server';
import { otpRequestSchema, requestMobileOtp } from '@/modules/identity';
import { extractRequestMeta } from '@/modules/identity/infrastructure/http';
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
      `otp-req:${meta.ipAddress ?? 'unknown'}`,
      15,
      60_000
    );
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many OTP requests. Please wait.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const body = await request.json().catch(() => null);
    const parsed = validateInput(otpRequestSchema, body);
    const result = await requestMobileOtp(parsed, meta);
    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
