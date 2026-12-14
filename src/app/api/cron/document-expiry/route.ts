import { createHash, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { syncDriverDocumentExpiry } from '@/modules/driver/application/document-expiry-service';
import { logger } from '@/shared/logger';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };
const MIN_SECRET_LENGTH = 16;

const digest = (v: string) => createHash('sha256').update(v).digest();

/** Constant-time comparison of two secrets (hashed first so lengths never leak). */
function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b));
}

async function handle(request: Request): Promise<NextResponse> {
  const secret = process.env['CRON_SECRET'];
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    // Never run unauthenticated.
    return NextResponse.json(
      { error: { code: 'CRON_DISABLED', message: 'Cron secret is not configured.' } },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const header = request.headers.get('authorization') ?? '';
  const match = /^Bearer (.+)$/.exec(header);
  if (!match || !safeEqual(match[1]!, secret)) {
    return NextResponse.json(
      { error: { code: 'UNAUTHORIZED', message: 'Invalid cron credentials.' } },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const counts = await syncDriverDocumentExpiry(new Date());
    return NextResponse.json({ ok: true, ...counts }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    logger.error('Document expiry cron failed', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return NextResponse.json(
      { error: { code: 'INTERNAL_ERROR', message: 'Document expiry sync failed.' } },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

/** Vercel Cron issues GET; POST is accepted for manual/other schedulers. */
export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
