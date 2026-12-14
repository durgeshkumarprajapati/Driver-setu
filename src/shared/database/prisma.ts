import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/generated/prisma/client';
import { buildPgPoolConfig } from '@/shared/database/connection-config';
import { getEnv } from '@/shared/env';

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  pgPool?: Pool;
};

function createPrismaClient(): PrismaClient {
  const env = getEnv();
  const pool =
    globalForPrisma.pgPool ??
    new Pool({
      ...buildPgPoolConfig(env.DATABASE_URL, {
        sslMode: env.DATABASE_SSL,
        ca: env.DATABASE_SSL_CA,
      }),
      max: env.DATABASE_POOL_MAX ?? (process.env['VERCEL'] ? 2 : 10),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });

  if (env.NODE_ENV !== 'production') {
    globalForPrisma.pgPool = pool;
  }

  const adapter = new PrismaPg(pool);
  return new PrismaClient({
    adapter,
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });
}

export const prisma: PrismaClient = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

export async function checkDatabaseHealth(): Promise<{ ok: boolean; latencyMs: number }> {
  const start = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true, latencyMs: Date.now() - start };
  } catch {
    return { ok: false, latencyMs: Date.now() - start };
  }
}

function isSerializationConflict(err: unknown): boolean {
  const code = (err as { code?: string; originalCode?: string } | null)?.code;
  const originalCode = (err as { originalCode?: string } | null)?.originalCode;
  const msg = err instanceof Error ? err.message : String(err);
  return (
    code === 'P2034' ||
    originalCode === '40001' ||
    msg.includes('TransactionWriteConflict') ||
    msg.includes('could not serialize access')
  );
}

export async function withSerializableRetry<T>(fn: () => Promise<T>, maxRetries = 5): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (isSerializationConflict(err) && attempt < maxRetries) {
        attempt += 1;
        await new Promise((r) => setTimeout(r, 25 * attempt));
        continue;
      }
      throw err;
    }
  }
}
