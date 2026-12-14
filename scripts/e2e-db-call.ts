import 'dotenv/config';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { hashPassword } from '../src/modules/identity/domain/password';
import { buildPgPoolConfig, type DatabaseSslMode } from '../src/shared/database/connection-config';

/**
 * Test-only helper: runs ONE Prisma call described as JSON on stdin and prints the JSON result.
 * Playwright loads specs as CommonJS, which cannot import the ESM Prisma client, so the e2e specs
 * call this through `tests/e2e/helpers/db.ts`. Never imported by application code.
 * Dates travel as { "__date": ISO }; { "__hash": "pw" } becomes a password hash.
 */
async function revive(value: unknown): Promise<unknown> {
  if (Array.isArray(value)) return Promise.all(value.map(revive));
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj['__date'] === 'string') return new Date(obj['__date']);
    if (typeof obj['__hash'] === 'string') return hashPassword(obj['__hash']);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) out[k] = await revive(v);
    return out;
  }
  return value;
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

async function main() {
  const databaseUrl = process.env['DATABASE_URL'];
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  if (process.env['APP_ENVIRONMENT'] === 'production')
    throw new Error('Refusing to run in production');
  const { model, method, args } = JSON.parse(await readStdin()) as {
    model: string;
    method: string;
    args: unknown;
  };
  const pool = new Pool(
    buildPgPoolConfig(databaseUrl, {
      sslMode: process.env['DATABASE_SSL'] as DatabaseSslMode | undefined,
      ca: process.env['DATABASE_SSL_CA'],
    })
  );
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
  try {
    const delegate = (
      prisma as unknown as Record<string, Record<string, (a: unknown) => Promise<unknown>>>
    )[model];
    const fn = delegate?.[method];
    if (typeof fn !== 'function') throw new Error(`Unknown call ${model}.${method}`);
    const result = await fn.call(delegate, await revive(args));
    process.stdout.write('\n@@RESULT@@' + JSON.stringify(result ?? null, (_k, v) => v) + '\n');
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((err) => {
  process.stderr.write(String(err instanceof Error ? err.stack : err) + '\n');
  process.exit(1);
});
