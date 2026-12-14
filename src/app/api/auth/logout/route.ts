import { NextRequest, NextResponse } from 'next/server';
import { getCurrentSession, logoutCurrentSession } from '@/modules/identity';
import { clearSessionCookie, extractRequestMeta } from '@/modules/identity/infrastructure/http';
import { toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const session = await getCurrentSession();
    if (session) {
      await logoutCurrentSession(session.sessionId, session.userId, extractRequestMeta(request));
    }

    const response = NextResponse.json(
      { loggedOut: true },
      { status: 200, headers: NO_STORE_HEADERS }
    );
    clearSessionCookie(response);
    return response;
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
