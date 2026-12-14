import { NextRequest, NextResponse } from 'next/server';
import { DEFAULT_LOCALE, isSupportedLocale } from '@/config/locales';
import { initiateGoogleOAuthFlow, OAUTH_BINDING_COOKIE_NAME } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { extractRequestMeta } from '@/modules/identity/infrastructure/http';
import { getEnv } from '@/shared/env';
import { AppError, toErrorResponse } from '@/shared/errors';

export async function GET(request: NextRequest) {
  try {
    const meta = extractRequestMeta(request);
    const limit = await getRateLimiter().consume(
      `oauth-init:${meta.ipAddress ?? 'local'}`,
      20,
      60_000
    );
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many OAuth requests. Please wait.', 429);
    }

    const rawLocale = request.nextUrl.searchParams.get('locale') ?? DEFAULT_LOCALE;
    const locale = isSupportedLocale(rawLocale) ? rawLocale : DEFAULT_LOCALE;

    const { authorizationUrl, browserBindingToken, expiresAt } = await initiateGoogleOAuthFlow({
      purpose: 'SIGN_IN',
      locale,
    });

    const env = getEnv();
    const response = NextResponse.redirect(authorizationUrl);
    response.headers.set('Cache-Control', 'no-store');
    response.cookies.set(OAUTH_BINDING_COOKIE_NAME, browserBindingToken, {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      expires: expiresAt,
    });

    return response;
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }
}
