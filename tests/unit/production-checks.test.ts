import { describe, expect, it } from 'vitest';
import { maskEmail, maskPhone, maskSecret, scrubPii } from '@/shared/ops/mask';
import {
  assertNoSecretLeak,
  countByStatus,
  evaluateBucketProbe,
  evaluateDatabaseProbe,
  hasFailures,
  runProductionChecks,
  type EnvRecord,
} from '@/shared/ops/production-checks';
import { buildSystemStatus } from '@/shared/ops/system-status';

const GOOD: EnvRecord = {
  APP_ENVIRONMENT: 'production',
  NEXT_PUBLIC_APP_URL: 'https://app.driversetu.in',
  SESSION_SECRET: 's'.repeat(40),
  CRON_SECRET: 'c'.repeat(24),
  DATABASE_URL: 'postgresql://user:dbpassword123@db.example.supabase.co:5432/postgres',
  DATABASE_SSL: 'no-verify',
  RAZORPAY_MODE: 'live',
  RAZORPAY_KEY_ID: 'rzp_live_AbCdEf123456',
  RAZORPAY_KEY_SECRET: 'rzp-live-secret-value-123',
  RAZORPAY_WEBHOOK_SECRET: 'rzp-webhook-secret-value-123',
  OTP_PROVIDER: 'msg91',
  MSG91_AUTH_KEY: 'msg91-auth-key-value-123',
  MSG91_OTP_TEMPLATE_ID: 'tmpl_123',
  EMAIL_PROVIDER: 'brevo',
  BREVO_API_KEY: 'brevo-api-key-value-123',
  EMAIL_FROM_ADDRESS: 'no-reply@driversetu.in',
  STORAGE_PROVIDER: 'supabase-private',
  SUPABASE_URL: 'https://abc.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key-value-123456',
  SUPABASE_STORAGE_BUCKET: 'kyc-documents',
  RATE_LIMIT_PROVIDER: 'redis',
  UPSTASH_REDIS_REST_URL: 'https://x.upstash.io',
  UPSTASH_REDIS_REST_TOKEN: 'upstash-token-value-123',
  VAPID_PUBLIC_KEY: 'pub',
  VAPID_PRIVATE_KEY: 'priv-value-123',
  VAPID_SUBJECT: 'mailto:ops@driversetu.in',
  NEXT_PUBLIC_LEGAL_BUSINESS_NAME: 'DriverSetu Pvt Ltd',
  NEXT_PUBLIC_LEGAL_ADDRESS: 'Jabalpur',
  NEXT_PUBLIC_SUPPORT_EMAIL: 'help@driversetu.in',
};

function status(env: EnvRecord, id: string) {
  const r = runProductionChecks(env).find((c) => c.id === id);
  if (!r) throw new Error(`no check ${id}`);
  return r.status;
}
const without = (...keys: string[]): EnvRecord => {
  const e = { ...GOOD };
  for (const k of keys) delete e[k];
  return e;
};

describe('production checks (pure)', () => {
  it('a fully configured production env has no FAIL; only the manual bucket-privacy WARN', () => {
    const results = runProductionChecks(GOOD);
    expect(hasFailures(results)).toBe(false);
    expect(results.filter((r) => r.status === 'WARN').map((r) => r.id)).toEqual([
      'storage_bucket_private',
    ]);
    expect(assertNoSecretLeak(results, GOOD)).toEqual([]);
  });

  it.each([
    ['app_environment', { APP_ENVIRONMENT: 'demo' }],
    ['app_environment', { APP_ENVIRONMENT: undefined }],
    ['app_url', { NEXT_PUBLIC_APP_URL: 'http://app.driversetu.in' }],
    ['app_url', { NEXT_PUBLIC_APP_URL: 'https://localhost:3000' }],
    ['app_url', { NEXT_PUBLIC_APP_URL: 'https://127.0.0.1' }],
    ['app_url', { NEXT_PUBLIC_APP_URL: undefined }],
    ['app_url', { NEXT_PUBLIC_APP_URL: 'not a url' }],
    ['session_secret', { SESSION_SECRET: 'short' }],
    ['session_secret', { SESSION_SECRET: undefined }],
    ['cron_secret', { CRON_SECRET: 'x'.repeat(15) }],
    ['cron_secret', { CRON_SECRET: undefined }],
    ['database_url', { DATABASE_URL: 'mysql://x/y' }],
    ['database_url', { DATABASE_URL: undefined }],
    ['database_ssl', { DATABASE_SSL: 'disable' }],
    ['payment_provider', { PAYMENT_PROVIDER: 'test' }],
    ['payment_provider', { RAZORPAY_KEY_ID: undefined }],
    ['razorpay_mode', { RAZORPAY_MODE: 'test' }],
    ['razorpay_mode', { RAZORPAY_MODE: undefined }],
    ['razorpay_key_id', { RAZORPAY_KEY_ID: 'rzp_test_abc' }],
    ['razorpay_key_id', { RAZORPAY_KEY_ID: 'abc' }],
    ['razorpay_key_id', { RAZORPAY_KEY_ID: undefined }],
    ['razorpay_key_secret', { RAZORPAY_KEY_SECRET: undefined }],
    ['razorpay_webhook_secret', { RAZORPAY_WEBHOOK_SECRET: '  ' }],
    ['otp_provider', { OTP_PROVIDER: 'test' }],
    ['otp_provider', { MSG91_AUTH_KEY: undefined }],
    ['otp_provider', { MSG91_OTP_TEMPLATE_ID: undefined }],
    ['email_provider', { EMAIL_PROVIDER: 'test' }],
    ['email_provider', { BREVO_API_KEY: undefined }],
    ['email_provider', { EMAIL_FROM_ADDRESS: undefined }],
    ['email_provider', { EMAIL_FROM_ADDRESS: 'not-an-email' }],
    ['storage_provider', { STORAGE_PROVIDER: 'local-private' }],
    ['storage_provider', { SUPABASE_URL: undefined }],
    ['storage_provider', { SUPABASE_URL: 'http://abc.supabase.co' }],
    ['storage_provider', { SUPABASE_SERVICE_ROLE_KEY: undefined }],
    ['rate_limit', { RATE_LIMIT_PROVIDER: 'memory' }],
    ['rate_limit', { UPSTASH_REDIS_REST_URL: undefined }],
    ['rate_limit', { UPSTASH_REDIS_REST_TOKEN: undefined }],
    ['vapid', { VAPID_PUBLIC_KEY: undefined }],
    ['vapid', { VAPID_PRIVATE_KEY: undefined }],
    ['vapid', { VAPID_SUBJECT: undefined }],
  ] as [string, EnvRecord][])('FAIL %s when %j', (id, patch) => {
    expect(status({ ...GOOD, ...patch }, id)).toBe('FAIL');
  });

  it('accepts resend with its own key', () => {
    const env = {
      ...without('BREVO_API_KEY'),
      EMAIL_PROVIDER: 'resend',
      RESEND_API_KEY: 'resend-key-123',
    };
    expect(status(env, 'email_provider')).toBe('PASS');
    expect(status({ ...env, RESEND_API_KEY: undefined }, 'email_provider')).toBe('FAIL');
  });

  it('WARNs (not FAIL) for missing legal details, remote DB without DATABASE_SSL, verify without CA', () => {
    expect(status(without('NEXT_PUBLIC_LEGAL_ADDRESS'), 'legal')).toBe('WARN');
    expect(status(without('NEXT_PUBLIC_SUPPORT_EMAIL'), 'legal')).toBe('WARN');
    expect(status(without('DATABASE_SSL'), 'database_ssl')).toBe('WARN');
    expect(status({ ...GOOD, DATABASE_SSL: 'verify' }, 'database_ssl')).toBe('WARN');
    expect(
      status({ ...GOOD, DATABASE_SSL: 'verify', DATABASE_SSL_CA: 'pem' }, 'database_ssl')
    ).toBe('PASS');
  });

  it('does not require TLS for a local database', () => {
    const env = { ...without('DATABASE_SSL'), DATABASE_URL: 'postgresql://u:p@localhost:5432/db' };
    expect(status(env, 'database_ssl')).toBe('PASS');
  });

  it('always reminds that the KYC bucket must be private', () => {
    const r = runProductionChecks(GOOD).find((c) => c.id === 'storage_bucket_private')!;
    expect(r.status).toBe('WARN');
    expect(r.message).toMatch(/PRIVATE/);
  });

  it('treats a blank PAYMENT_PROVIDER as auto-resolve to razorpay when both keys exist', () => {
    expect(status({ ...GOOD, PAYMENT_PROVIDER: '' }, 'payment_provider')).toBe('PASS');
  });

  it('never prints secret values in any message', () => {
    // Break every secret so the failure messages are as verbose as they get.
    const broken = { ...GOOD, RAZORPAY_KEY_ID: 'rzp_test_SECRETKEYID99', APP_ENVIRONMENT: 'demo' };
    const results = runProductionChecks(broken);
    const text = JSON.stringify(results);
    for (const k of [
      'SESSION_SECRET',
      'CRON_SECRET',
      'RAZORPAY_KEY_SECRET',
      'RAZORPAY_WEBHOOK_SECRET',
      'MSG91_AUTH_KEY',
      'BREVO_API_KEY',
      'SUPABASE_SERVICE_ROLE_KEY',
      'UPSTASH_REDIS_REST_TOKEN',
      'VAPID_PRIVATE_KEY',
    ]) {
      expect(text).not.toContain(GOOD[k]!);
    }
    expect(text).not.toContain('dbpassword123');
    expect(text).not.toContain('SECRETKEYID99');
    expect(assertNoSecretLeak(results, broken)).toEqual([]);
  });

  it('the leak guard detects a leaked secret', () => {
    expect(
      assertNoSecretLeak(
        [{ id: 'x', status: 'PASS', title: 't', message: `key ${GOOD.SESSION_SECRET}` }],
        GOOD
      )
    ).toEqual(['SESSION_SECRET']);
  });

  it('counts by status', () => {
    expect(countByStatus(runProductionChecks(GOOD))).toEqual({ PASS: 17, WARN: 1, FAIL: 0 });
  });
});

describe('database and bucket probes (pure)', () => {
  it('unreachable database is a FAIL with a hint', () => {
    const r = evaluateDatabaseProbe({
      reachable: false,
      error: 'ECONNREFUSED',
      appliedMigrations: null,
      expectedMigrations: 5,
    });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ id: 'database_reachable', status: 'FAIL' });
  });

  it('pending migrations FAIL; equal PASS; unknown WARN; ahead WARN', () => {
    const m = (applied: number | null, expected: number | null) =>
      evaluateDatabaseProbe({
        reachable: true,
        appliedMigrations: applied,
        expectedMigrations: expected,
      }).find((r) => r.id === 'migrations')!;
    expect(m(3, 5)).toMatchObject({ status: 'FAIL' });
    expect(m(3, 5).message).toContain('2 migration(s) pending');
    expect(m(5, 5).status).toBe('PASS');
    expect(m(null, 5).status).toBe('WARN');
    expect(m(5, null).status).toBe('WARN');
    expect(m(6, 5).status).toBe('WARN');
  });

  it('bucket probe: private PASS, public FAIL, missing FAIL, auth FAIL, network WARN', () => {
    expect(evaluateBucketProbe('b', { httpStatus: 200, isPublic: false }).status).toBe('PASS');
    expect(evaluateBucketProbe('b', { httpStatus: 200, isPublic: true }).status).toBe('FAIL');
    expect(evaluateBucketProbe('b', { httpStatus: 404 }).status).toBe('FAIL');
    expect(evaluateBucketProbe('b', { httpStatus: 401 }).status).toBe('FAIL');
    expect(evaluateBucketProbe('b', { httpStatus: null }).status).toBe('WARN');
    expect(evaluateBucketProbe('b', { httpStatus: 200 }).status).toBe('WARN');
  });
});

describe('masking helpers', () => {
  it('masks secrets, phones and emails', () => {
    expect(maskSecret(undefined)).toBe('(not set)');
    expect(maskSecret('short')).toBe('****');
    expect(maskSecret('abcdefghijklmnop')).not.toContain('abcdefghijklmn');
    expect(maskPhone('+919902060001')).toBe('+91********01');
    expect(maskPhone('+919902060001')).not.toContain('9902060');
    expect(maskEmail('jane.doe@example.com')).toBe('j*******@example.com');
    expect(maskEmail('a@b.co')).toBe('a**@b.co');
  });

  it('scrubs numbers and emails out of provider messages', () => {
    const out = scrubPii('Invalid mobile +91 99020 60001 or jane@example.com rejected');
    expect(out).not.toMatch(/9902|jane/);
    expect(out).toContain('[number]');
    expect(out).toContain('[email]');
  });
});

describe('system status (no secrets)', () => {
  it('reports LIVE providers for a complete production env and exposes no values', () => {
    const s = buildSystemStatus(GOOD);
    expect(s.environment).toBe('production');
    const by = Object.fromEntries(s.providers.map((p) => [p.id, p.state]));
    expect(by).toEqual({
      payments: 'LIVE',
      sms: 'LIVE',
      email: 'LIVE',
      storage: 'LIVE',
      rateLimiter: 'LIVE',
      push: 'LIVE',
      cron: 'LIVE',
    });
    const text = JSON.stringify(s);
    for (const k of [
      'SESSION_SECRET',
      'CRON_SECRET',
      'RAZORPAY_KEY_SECRET',
      'RAZORPAY_WEBHOOK_SECRET',
      'MSG91_AUTH_KEY',
      'BREVO_API_KEY',
      'SUPABASE_SERVICE_ROLE_KEY',
      'UPSTASH_REDIS_REST_TOKEN',
      'VAPID_PRIVATE_KEY',
      'DATABASE_URL',
    ]) {
      expect(text).not.toContain(GOOD[k]!);
    }
  });

  it('reports TEST / UNCONFIGURED for a bare demo env', () => {
    const s = buildSystemStatus({ DATABASE_URL: 'postgresql://u:p@localhost/db' });
    const by = Object.fromEntries(s.providers.map((p) => [p.id, p.state]));
    expect(by).toEqual({
      payments: 'TEST',
      sms: 'TEST',
      email: 'TEST',
      storage: 'TEST',
      rateLimiter: 'TEST',
      push: 'UNCONFIGURED',
      cron: 'UNCONFIGURED',
    });
    expect(s.environment).toBe('demo');
  });

  it('flags half-configured providers as INVALID and Razorpay test keys as TEST', () => {
    const s = buildSystemStatus({
      ...GOOD,
      MSG91_AUTH_KEY: undefined,
      VAPID_SUBJECT: undefined,
      RAZORPAY_MODE: 'test',
      RAZORPAY_KEY_ID: 'rzp_test_x',
    });
    const by = Object.fromEntries(s.providers.map((p) => [p.id, p.state]));
    expect(by['sms']).toBe('INVALID');
    expect(by['push']).toBe('INVALID');
    expect(by['payments']).toBe('TEST');
  });
});
