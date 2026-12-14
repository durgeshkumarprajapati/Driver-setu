import { NextResponse } from 'next/server';
import { checkDatabaseHealth } from '@/shared/database/prisma';
import { getEnv } from '@/shared/env';
import { toErrorResponse } from '@/shared/errors';
import { logger } from '@/shared/logger';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const env = getEnv();
    const db = await checkDatabaseHealth();

    const status = db.ok ? 'ok' : 'degraded';
    const httpStatus = db.ok ? 200 : 503;

    if (!db.ok) {
      logger.warn('Health check degraded: database unreachable', { latencyMs: db.latencyMs });
    }

    return NextResponse.json(
      {
        status,
        environment: env.APP_ENVIRONMENT,
        database: db,
        timestamp: new Date().toISOString(),
      },
      { status: httpStatus }
    );
  } catch (err) {
    logger.error('Health check failed', { error: err });
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }
}
