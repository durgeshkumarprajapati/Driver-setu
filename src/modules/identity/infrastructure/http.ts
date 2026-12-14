import type { NextRequest, NextResponse } from 'next/server';
import { getSessionCookieOptions, SESSION_COOKIE_NAME, type RequestMeta } from '@/modules/identity';

export function extractRequestMeta(request: NextRequest): RequestMeta {
  const forwarded = request.headers.get('x-forwarded-for');
  const ipAddress = forwarded ? (forwarded.split(',')[0]?.trim() ?? null) : null;
  const userAgent = request.headers.get('user-agent');
  const correlationId = request.headers.get('x-request-id') ?? crypto.randomUUID();

  return { ipAddress, userAgent, correlationId };
}

export function attachSessionCookie(
  response: NextResponse,
  rawToken: string,
  expiresAt: Date
): void {
  const opts = getSessionCookieOptions(expiresAt);
  response.cookies.set(opts.name, rawToken, {
    httpOnly: opts.httpOnly,
    secure: opts.secure,
    sameSite: opts.sameSite,
    path: opts.path,
    expires: opts.expires,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.delete(SESSION_COOKIE_NAME);
}
