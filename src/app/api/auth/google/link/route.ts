import { NextRequest, NextResponse } from 'next/server';
import { DEFAULT_LOCALE, isSupportedLocale } from '@/config/locales';
import {
  getLinkedGoogleAccount,
  initiateGoogleOAuthFlow,
  OAUTH_BINDING_COOKIE_NAME,
  requirePermission,
  unlinkGoogleAccount,
} from '@/modules/identity';
import { extractRequestMeta } from '@/modules/identity/infrastructure/http';
import { getEnv } from '@/shared/env';
import { toErrorResponse } from '@/shared/errors';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    const session = await requirePermission('identity:read:self');
    const status = await getLinkedGoogleAccount(session.userId);
    return NextResponse.json(status, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requirePermission('identity:update:self');
    const body = (await request.json().catch(() => ({}))) as { locale?: string };
    const locale = body?.locale && isSupportedLocale(body.locale) ? body.locale : DEFAULT_LOCALE;

    const { authorizationUrl, browserBindingToken, expiresAt } = await initiateGoogleOAuthFlow({
      purpose: 'LINK',
      userId: session.userId,
      locale,
    });

    const env = getEnv();
    const response = NextResponse.json({ authorizationUrl }, { status: 200, headers: NO_STORE });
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
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const session = await requirePermission('identity:update:self');
    await unlinkGoogleAccount(session.userId, extractRequestMeta(request));
    return NextResponse.json({ unlinked: true }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}
