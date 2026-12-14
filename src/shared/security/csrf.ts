import type { NextRequest } from 'next/server';
import { ForbiddenError } from '@/shared/errors';

const STATE_CHANGING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

/**
 * Enforces same-origin CSRF protection on state-changing API requests.
 * Legitimate external webhooks (e.g. Razorpay) must NOT call this helper
 * and must instead verify cryptographic webhook signatures.
 */
export function assertSameOriginRequest(request: NextRequest): void {
  if (!STATE_CHANGING_METHODS.has(request.method.toUpperCase())) {
    return;
  }

  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite.toLowerCase() === 'cross-site') {
    throw new ForbiddenError('Cross-site requests are not permitted');
  }

  const expectedOrigin = request.nextUrl.origin;
  const originHeader = request.headers.get('origin');
  if (originHeader) {
    if (originHeader !== expectedOrigin) {
      throw new ForbiddenError('Invalid request origin');
    }
    return;
  }

  const refererHeader = request.headers.get('referer');
  if (refererHeader) {
    try {
      const refOrigin = new URL(refererHeader).origin;
      if (refOrigin !== expectedOrigin) {
        throw new ForbiddenError('Invalid request referer origin');
      }
    } catch (err) {
      if (err instanceof ForbiddenError) throw err;
      throw new ForbiddenError('Malformed referer header');
    }
  }
}
