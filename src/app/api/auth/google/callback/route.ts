import { NextRequest, NextResponse } from 'next/server';
import { DEFAULT_LOCALE } from '@/config/locales';
import { handleGoogleOAuthCallback, OAUTH_BINDING_COOKIE_NAME } from '@/modules/identity';
import { attachSessionCookie, extractRequestMeta } from '@/modules/identity/infrastructure/http';
import { ConflictError } from '@/shared/errors';
import { logger } from '@/shared/logger';

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const oauthError = sp.get('error');
  const code = sp.get('code') ?? '';
  const state = sp.get('state') ?? '';
  const browserBindingToken = request.cookies.get(OAUTH_BINDING_COOKIE_NAME)?.value;

  if (oauthError) {
    const targetUrl = new URL(`/${DEFAULT_LOCALE}/login`, request.url);
    targetUrl.searchParams.set(
      'oauthError',
      oauthError === 'access_denied' ? 'cancelled' : 'failed'
    );
    const res = NextResponse.redirect(targetUrl);
    res.cookies.delete(OAUTH_BINDING_COOKIE_NAME);
    res.headers.set('Cache-Control', 'no-store');
    return res;
  }

  try {
    const result = await handleGoogleOAuthCallback({
      code,
      state,
      browserBindingToken,
      meta: extractRequestMeta(request),
    });

    const targetUrl = new URL(`/${result.locale}${result.redirectPath}`, request.url);
    if (result.purpose === 'LINK') {
      targetUrl.searchParams.set('googleLinked', '1');
    }

    const response = NextResponse.redirect(targetUrl);
    response.headers.set('Cache-Control', 'no-store');
    response.cookies.delete(OAUTH_BINDING_COOKIE_NAME);

    if (result.session) {
      attachSessionCookie(response, result.session.rawToken, result.session.expiresAt);
    }

    return response;
  } catch (err) {
    logger.warn('Google OAuth callback rejected', { error: err });
    const targetUrl = new URL(`/${DEFAULT_LOCALE}/login`, request.url);
    targetUrl.searchParams.set(
      'oauthError',
      err instanceof ConflictError ? 'account_exists_link_required' : 'failed'
    );
    const res = NextResponse.redirect(targetUrl);
    res.cookies.delete(OAUTH_BINDING_COOKIE_NAME);
    res.headers.set('Cache-Control', 'no-store');
    return res;
  }
}
