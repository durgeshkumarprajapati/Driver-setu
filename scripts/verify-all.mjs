#!/usr/bin/env node
/**
 * Runs every release check in order, saves full logs, and prints one summary you can paste back.
 *   npm run verify            # everything (needs the database from .env and a free port 3100)
 *   npm run verify -- --fast  # skip build + browser tests
 * Logs: verify-report/<step>.log
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const fast = process.argv.includes('--fast');
const logDir = 'verify-report';
// NOTE: not under test-results/ — Playwright wipes that folder when the browser tests start.
mkdirSync(logDir, { recursive: true });

const steps = [
  { id: '1-prisma-validate', cmd: 'npx prisma validate' },
  {
    id: '2-migrations-applied',
    cmd: 'npx prisma migrate status',
    // `migrate status` exits non-zero when migrations are pending; make the hint explicit
    hint: 'Pending migrations: run `npx prisma migrate deploy`',
  },
  { id: '3-typecheck', cmd: 'npm run typecheck' },
  { id: '4-lint', cmd: 'npm run lint' },
  { id: '5-unit-and-integration', cmd: 'npx vitest run' },
  ...(fast
    ? []
    : [
        { id: '6-build', cmd: 'npm run build' },
        { id: '7-e2e-browser', cmd: 'npx playwright test' },
      ]),
  { id: '8-dependency-audit', cmd: 'npm audit --omit=dev', optional: true },
];

const results = [];
for (const step of steps) {
  process.stdout.write(`\n=== ${step.id}: ${step.cmd}\n`);
  const started = Date.now();
  const r = spawnSync(step.cmd, {
    shell: true,
    encoding: 'utf8',
    env: process.env,
    maxBuffer: 256 * 1024 * 1024,
  });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  writeFileSync(`${logDir}/${step.id}.log`, out);
  const ok = r.status === 0;
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  results.push({ ...step, ok, secs, out });
  console.log(`${ok ? 'PASS' : step.optional ? 'WARN' : 'FAIL'}  (${secs}s)`);
  if (!ok && !step.optional) {
    const tail = out.trim().split('\n').slice(-25).join('\n');
    console.log(tail);
    if (step.hint) console.log(`HINT: ${step.hint}`);
  }
}

const summarize = (id, out) => {
  if (id === '5-unit-and-integration') {
    const m = out.match(/Test Files\s+.*\n\s*Tests\s+.*/);
    return m ? m[0].replace(/\s+/g, ' ') : '';
  }
  if (id === '7-e2e-browser') {
    const lines = out.split('\n').filter((l) => /\b(passed|failed|flaky|skipped)\b/.test(l));
    return lines.slice(-3).join(' | ').replace(/\s+/g, ' ');
  }
  if (id === '8-dependency-audit') {
    const m = out.match(/(\d+ (?:high|critical|moderate|low)[^\n]*)/);
    return m ? m[1] : '';
  }
  return '';
};

const failed = results.filter((r) => !r.ok && !r.optional);
const report = [
  '# DriverSetu release verification',
  `Run: ${new Date().toISOString()}${fast ? ' (fast mode: build and browser tests skipped)' : ''}`,
  '',
  '| Step | Result | Time | Detail |',
  '|---|---|---|---|',
  ...results.map(
    (r) =>
      `| ${r.id} | ${r.ok ? 'PASS' : r.optional ? 'WARN' : 'FAIL'} | ${r.secs}s | ${summarize(r.id, r.out)} |`
  ),
  '',
  failed.length === 0
    ? 'ALL REQUIRED CHECKS PASSED'
    : `FAILED: ${failed.map((f) => f.id).join(', ')} (see ${logDir}/<step>.log)`,
].join('\n');
writeFileSync(`${logDir}/REPORT.md`, report + '\n');
console.log(`\n${report}\n\nSaved: ${logDir}/REPORT.md`);
process.exit(failed.length === 0 ? 0 : 1);
