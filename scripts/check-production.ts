import 'dotenv/config';
import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { getEnv } from '../src/shared/env';
import {
  assertNoSecretLeak,
  countByStatus,
  evaluateBucketProbe,
  evaluateDatabaseProbe,
  hasFailures,
  runProductionChecks,
  type BucketProbe,
  type CheckResult,
  type DatabaseProbe,
} from '../src/shared/ops/production-checks';
import { scrubPii } from '../src/shared/ops/mask';

/**
 * Go-live readiness report. Prints PASS / WARN / FAIL per check (never secret values) and exits 1 on any FAIL.
 *   npm run check:production              (config + database + migrations)
 *   npm run check:production -- --network (also asks Supabase whether the KYC bucket is private)
 * Run it with the PRODUCTION environment variables loaded (e.g. `vercel env pull .env.production.local`
 * then `npx dotenv -e .env.production.local -- npm run check:production`, or export them in the shell).
 */
const NETWORK = process.argv.includes('--network');
const ICON = { PASS: 'PASS', WARN: 'WARN', FAIL: 'FAIL' } as const;

function tidy(err: unknown): string {
  const text = err instanceof Error ? err.message : 'unknown error';
  const message = /Message: `([^`]+)`/.exec(text)?.[1] ?? text;
  return scrubPii(message.replace(/\s+/g, ' ').trim()).slice(0, 160);
}

function countMigrationFolders(): number | null {
  const dir = join(process.cwd(), 'prisma', 'migrations');
  if (!existsSync(dir)) return null;
  return readdirSync(dir, { withFileTypes: true }).filter(
    (d) => d.isDirectory() && existsSync(join(dir, d.name, 'migration.sql'))
  ).length;
}

async function probeDatabase(): Promise<DatabaseProbe> {
  const expectedMigrations = countMigrationFolders();
  try {
    // Imported lazily: it builds the pool from validated env.
    const { prisma } = await import('../src/shared/database/prisma');
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch (err) {
      await prisma.$disconnect().catch(() => undefined);
      return {
        reachable: false,
        error: tidy(err),
        appliedMigrations: null,
        expectedMigrations,
      };
    }
    let applied: number | null = null;
    try {
      const rows = await prisma.$queryRaw<{ count: bigint }[]>`
        SELECT count(*)::bigint AS count FROM _prisma_migrations
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
      applied = Number(rows[0]?.count ?? 0);
    } catch {
      applied = null; // table missing or unreadable
    }
    await prisma.$disconnect().catch(() => undefined);
    return { reachable: true, appliedMigrations: applied, expectedMigrations };
  } catch (err) {
    return {
      reachable: false,
      error: tidy(err),
      appliedMigrations: null,
      expectedMigrations,
    };
  }
}

async function probeBucket(): Promise<{ bucket: string; probe: BucketProbe }> {
  const url = process.env['SUPABASE_URL']!.replace(/\/+$/, '');
  const key = process.env['SUPABASE_SERVICE_ROLE_KEY']!;
  const bucket = process.env['SUPABASE_STORAGE_BUCKET']?.trim() || 'kyc-documents';
  try {
    const res = await fetch(`${url}/storage/v1/bucket/${encodeURIComponent(bucket)}`, {
      headers: { Authorization: `Bearer ${key}`, apikey: key },
      signal: AbortSignal.timeout(10_000),
    });
    let isPublic: boolean | undefined;
    if (res.ok) {
      const json = (await res.json().catch(() => null)) as { public?: boolean } | null;
      if (typeof json?.public === 'boolean') isPublic = json.public;
    }
    return { bucket, probe: { httpStatus: res.status, isPublic } };
  } catch (err) {
    return {
      bucket,
      probe: { httpStatus: null, error: err instanceof Error ? err.name : 'network error' },
    };
  }
}

async function main() {
  let results: CheckResult[] = runProductionChecks(process.env);

  // The app's own env loader: anything it rejects would also crash the deployed app at start-up.
  let envLoads = true;
  try {
    getEnv();
    results.push({
      id: 'env_loader',
      status: 'PASS',
      title: 'Environment validation',
      message: 'The app env loader accepts this configuration.',
    });
  } catch (err) {
    envLoads = false;
    results.push({
      id: 'env_loader',
      status: 'FAIL',
      title: 'Environment validation',
      message: `The app would refuse to start: ${scrubPii(err instanceof Error ? err.message : 'invalid env')}`,
    });
  }

  if (envLoads) {
    results = results.concat(evaluateDatabaseProbe(await probeDatabase()));
  } else {
    results.push({
      id: 'database_reachable',
      status: 'FAIL',
      title: 'Database connection',
      message: 'Skipped: fix the environment validation error first.',
    });
  }

  if (
    NETWORK &&
    process.env['STORAGE_PROVIDER'] === 'supabase-private' &&
    process.env['SUPABASE_URL'] &&
    process.env['SUPABASE_SERVICE_ROLE_KEY']
  ) {
    const { bucket, probe } = await probeBucket();
    results = results.map((r) =>
      r.id === 'storage_bucket_private' ? evaluateBucketProbe(bucket, probe) : r
    );
  }

  const leaks = assertNoSecretLeak(results, process.env);
  if (leaks.length) {
    console.error(
      `INTERNAL ERROR: a secret value (${leaks.join(', ')}) leaked into a result; aborting.`
    );
    process.exit(2);
  }

  for (const r of results) {
    console.info(`${ICON[r.status]}  ${r.title}: ${r.message}`);
  }
  const c = countByStatus(results);
  console.info(`\n${c.PASS} passed, ${c.WARN} warning(s), ${c.FAIL} failed.`);
  if (!NETWORK) {
    console.info(
      'Tip: add --network to also verify the Supabase bucket is private (makes one HTTPS call).'
    );
  }
  if (hasFailures(results)) {
    console.error('NOT READY FOR GO-LIVE: fix every FAIL above.');
    process.exit(1);
  }
  console.info(c.WARN ? 'Ready, but review the warnings.' : 'All checks passed.');
  process.exit(0);
}

main().catch((err) => {
  console.error('FAIL: check-production crashed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
