import { maskSecret } from './mask';

/**
 * Pure production-readiness evaluation of an environment record. No I/O: the CLI script
 * (scripts/check-production.ts) and the admin system-status page both call these functions.
 * Secret values are never placed in any result message.
 */
export type CheckStatus = 'PASS' | 'WARN' | 'FAIL';

export interface CheckResult {
  id: string;
  status: CheckStatus;
  /** Short English label (CLI only; the admin page renders its own translated labels by id). */
  title: string;
  /** Actionable English message (CLI only). Never contains secret values. */
  message: string;
}

export type EnvRecord = Record<string, string | undefined>;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '0.0.0.0', 'host.docker.internal']);

function val(env: EnvRecord, key: string): string | undefined {
  const v = env[key]?.trim();
  return v ? v : undefined;
}

function res(id: string, status: CheckStatus, title: string, message: string): CheckResult {
  return { id, status, title, message };
}

export function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^\[|\]$/g, '').toLowerCase();
  } catch {
    return null;
  }
}

export function isLocalHost(host: string | null): boolean {
  if (!host) return false;
  return LOCAL_HOSTS.has(host) || host.endsWith('.localhost') || host.endsWith('.local');
}

/** The payment provider the app will actually use (mirrors src/shared/env). */
export function resolvePaymentProvider(env: EnvRecord): 'razorpay' | 'test' {
  const explicit = val(env, 'PAYMENT_PROVIDER');
  if (explicit === 'razorpay' || explicit === 'test') return explicit;
  return val(env, 'RAZORPAY_KEY_ID') && val(env, 'RAZORPAY_KEY_SECRET') ? 'razorpay' : 'test';
}

function requireAll(env: EnvRecord, keys: string[]): { missing: string[] } {
  return { missing: keys.filter((k) => !val(env, k)) };
}

export function runProductionChecks(env: EnvRecord): CheckResult[] {
  const out: CheckResult[] = [];

  // --- Environment & URL ---
  const appEnv = val(env, 'APP_ENVIRONMENT');
  out.push(
    appEnv === 'production'
      ? res('app_environment', 'PASS', 'APP_ENVIRONMENT', 'APP_ENVIRONMENT=production.')
      : res(
          'app_environment',
          'FAIL',
          'APP_ENVIRONMENT',
          `APP_ENVIRONMENT is "${appEnv ?? 'unset'}". Set APP_ENVIRONMENT=production (demo mode shows demo data and test providers).`
        )
  );

  const appUrl = val(env, 'NEXT_PUBLIC_APP_URL');
  const appHost = appUrl ? hostOf(appUrl) : null;
  if (!appUrl) {
    out.push(
      res(
        'app_url',
        'FAIL',
        'NEXT_PUBLIC_APP_URL',
        'NEXT_PUBLIC_APP_URL is not set. Use your public https URL.'
      )
    );
  } else if (!appHost) {
    out.push(
      res('app_url', 'FAIL', 'NEXT_PUBLIC_APP_URL', 'NEXT_PUBLIC_APP_URL is not a valid URL.')
    );
  } else if (!appUrl.toLowerCase().startsWith('https://')) {
    out.push(
      res(
        'app_url',
        'FAIL',
        'NEXT_PUBLIC_APP_URL',
        'NEXT_PUBLIC_APP_URL must start with https:// (cookies, Razorpay and web push need TLS).'
      )
    );
  } else if (isLocalHost(appHost)) {
    out.push(
      res(
        'app_url',
        'FAIL',
        'NEXT_PUBLIC_APP_URL',
        `NEXT_PUBLIC_APP_URL points to ${appHost}. Use your real public domain.`
      )
    );
  } else {
    out.push(
      res('app_url', 'PASS', 'NEXT_PUBLIC_APP_URL', `Public URL host is ${appHost} (https).`)
    );
  }

  // --- Secrets ---
  const session = val(env, 'SESSION_SECRET');
  out.push(
    session && session.length >= 32
      ? res('session_secret', 'PASS', 'SESSION_SECRET', `Set (${session.length} chars).`)
      : res(
          'session_secret',
          'FAIL',
          'SESSION_SECRET',
          `SESSION_SECRET must be at least 32 characters (currently ${session?.length ?? 0}). Generate one: openssl rand -hex 32`
        )
  );
  const cron = val(env, 'CRON_SECRET');
  out.push(
    cron && cron.length >= 16
      ? res('cron_secret', 'PASS', 'CRON_SECRET', `Set (${cron.length} chars).`)
      : res(
          'cron_secret',
          'FAIL',
          'CRON_SECRET',
          `CRON_SECRET must be at least 16 characters (currently ${cron?.length ?? 0}); without it the cron endpoints answer 503 and documents/bookings never expire. Generate: openssl rand -hex 24`
        )
  );

  // --- Database config (reachability is checked by the script) ---
  const dbUrl = val(env, 'DATABASE_URL');
  const dbHost = dbUrl ? hostOf(dbUrl) : null;
  if (!dbUrl || !/^postgres(ql)?:\/\//.test(dbUrl) || !dbHost) {
    out.push(
      res(
        'database_url',
        'FAIL',
        'DATABASE_URL',
        'DATABASE_URL is missing or not a postgresql:// URL.'
      )
    );
  } else {
    out.push(res('database_url', 'PASS', 'DATABASE_URL', `PostgreSQL host ${dbHost}.`));
    const remote = !isLocalHost(dbHost);
    const ssl = val(env, 'DATABASE_SSL');
    if (remote && ssl === 'disable') {
      out.push(
        res(
          'database_ssl',
          'FAIL',
          'DATABASE_SSL',
          'DATABASE_SSL=disable on a remote database sends data unencrypted. Use verify (with DATABASE_SSL_CA) or no-verify.'
        )
      );
    } else if (remote && !ssl) {
      out.push(
        res(
          'database_ssl',
          'WARN',
          'DATABASE_SSL',
          'Remote database but DATABASE_SSL is not set (defaults to verified TLS, which fails on Supabase without a CA). Set DATABASE_SSL=no-verify, or verify plus DATABASE_SSL_CA.'
        )
      );
    } else if (remote && ssl === 'verify' && !val(env, 'DATABASE_SSL_CA')) {
      out.push(
        res(
          'database_ssl',
          'WARN',
          'DATABASE_SSL',
          'DATABASE_SSL=verify without DATABASE_SSL_CA works only if the host certificate chains to a public CA (Supabase needs its CA file).'
        )
      );
    } else {
      out.push(
        res(
          'database_ssl',
          'PASS',
          'DATABASE_SSL',
          remote ? `TLS mode ${ssl}.` : 'Local database; TLS not required.'
        )
      );
    }
  }

  // --- Razorpay ---
  const provider = resolvePaymentProvider(env);
  out.push(
    provider === 'razorpay'
      ? res('payment_provider', 'PASS', 'PAYMENT_PROVIDER', 'Payments use Razorpay.')
      : res(
          'payment_provider',
          'FAIL',
          'PAYMENT_PROVIDER',
          'Payments resolve to the built-in TEST provider (no real money). Set RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET and unset PAYMENT_PROVIDER (or set it to razorpay).'
        )
  );
  const mode = val(env, 'RAZORPAY_MODE');
  out.push(
    mode === 'live'
      ? res('razorpay_mode', 'PASS', 'RAZORPAY_MODE', 'RAZORPAY_MODE=live.')
      : res(
          'razorpay_mode',
          'FAIL',
          'RAZORPAY_MODE',
          `RAZORPAY_MODE is "${mode ?? 'test (default)'}". Set RAZORPAY_MODE=live.`
        )
  );
  const keyId = val(env, 'RAZORPAY_KEY_ID');
  if (!keyId) {
    out.push(
      res(
        'razorpay_key_id',
        'FAIL',
        'RAZORPAY_KEY_ID',
        'RAZORPAY_KEY_ID is not set. Use the live key (rzp_live_...) from Razorpay Dashboard > Account & Settings > API Keys.'
      )
    );
  } else if (keyId.startsWith('rzp_test_')) {
    out.push(
      res(
        'razorpay_key_id',
        'FAIL',
        'RAZORPAY_KEY_ID',
        'RAZORPAY_KEY_ID is a TEST key (rzp_test_). Production must use a live key (rzp_live_).'
      )
    );
  } else if (!keyId.startsWith('rzp_live_')) {
    out.push(
      res(
        'razorpay_key_id',
        'FAIL',
        'RAZORPAY_KEY_ID',
        'RAZORPAY_KEY_ID must start with rzp_live_.'
      )
    );
  } else {
    out.push(res('razorpay_key_id', 'PASS', 'RAZORPAY_KEY_ID', 'Live key id (rzp_live_...).'));
  }
  out.push(
    val(env, 'RAZORPAY_KEY_SECRET')
      ? res('razorpay_key_secret', 'PASS', 'RAZORPAY_KEY_SECRET', 'Set.')
      : res(
          'razorpay_key_secret',
          'FAIL',
          'RAZORPAY_KEY_SECRET',
          'RAZORPAY_KEY_SECRET is not set (shown once when the live key is generated).'
        )
  );
  out.push(
    val(env, 'RAZORPAY_WEBHOOK_SECRET')
      ? res('razorpay_webhook_secret', 'PASS', 'RAZORPAY_WEBHOOK_SECRET', 'Set.')
      : res(
          'razorpay_webhook_secret',
          'FAIL',
          'RAZORPAY_WEBHOOK_SECRET',
          'RAZORPAY_WEBHOOK_SECRET is not set; every webhook (captures after the browser closes, refund results) is rejected until it is.'
        )
  );

  // --- SMS ---
  const otp = val(env, 'OTP_PROVIDER');
  if (otp !== 'msg91') {
    out.push(
      res(
        'otp_provider',
        'FAIL',
        'OTP_PROVIDER',
        `OTP_PROVIDER is "${otp ?? 'test (default)'}"; no SMS would be sent. Set OTP_PROVIDER=msg91.`
      )
    );
  } else {
    const { missing } = requireAll(env, ['MSG91_AUTH_KEY', 'MSG91_OTP_TEMPLATE_ID']);
    out.push(
      missing.length
        ? res(
            'otp_provider',
            'FAIL',
            'OTP_PROVIDER',
            `OTP_PROVIDER=msg91 but ${missing.join(', ')} not set.`
          )
        : res('otp_provider', 'PASS', 'OTP_PROVIDER', 'MSG91 with auth key and template id set.')
    );
  }

  // --- Email ---
  const email = val(env, 'EMAIL_PROVIDER');
  if (email !== 'brevo' && email !== 'resend') {
    out.push(
      res(
        'email_provider',
        'FAIL',
        'EMAIL_PROVIDER',
        `EMAIL_PROVIDER is "${email ?? 'test (default)'}"; no email would be sent. Set EMAIL_PROVIDER=brevo or resend.`
      )
    );
  } else {
    const keyName = email === 'brevo' ? 'BREVO_API_KEY' : 'RESEND_API_KEY';
    const { missing } = requireAll(env, [keyName, 'EMAIL_FROM_ADDRESS']);
    const from = val(env, 'EMAIL_FROM_ADDRESS');
    if (missing.length) {
      out.push(
        res(
          'email_provider',
          'FAIL',
          'EMAIL_PROVIDER',
          `EMAIL_PROVIDER=${email} but ${missing.join(', ')} not set.`
        )
      );
    } else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(from!)) {
      out.push(
        res(
          'email_provider',
          'FAIL',
          'EMAIL_PROVIDER',
          'EMAIL_FROM_ADDRESS is not a valid email address.'
        )
      );
    } else {
      out.push(
        res(
          'email_provider',
          'PASS',
          'EMAIL_PROVIDER',
          `${email} with API key and sender address set. Make sure the sending domain has SPF, DKIM and DMARC.`
        )
      );
    }
  }

  // --- Storage ---
  const storage = val(env, 'STORAGE_PROVIDER');
  if (storage !== 'supabase-private') {
    out.push(
      res(
        'storage_provider',
        'FAIL',
        'STORAGE_PROVIDER',
        `STORAGE_PROVIDER is "${storage ?? 'local-private (default)'}"; KYC files would not survive serverless deploys. Set STORAGE_PROVIDER=supabase-private.`
      )
    );
  } else {
    const { missing } = requireAll(env, ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']);
    const bucket = val(env, 'SUPABASE_STORAGE_BUCKET') ?? 'kyc-documents';
    const su = val(env, 'SUPABASE_URL');
    if (missing.length) {
      out.push(
        res(
          'storage_provider',
          'FAIL',
          'STORAGE_PROVIDER',
          `STORAGE_PROVIDER=supabase-private but ${missing.join(', ')} not set.`
        )
      );
    } else if (!su!.toLowerCase().startsWith('https://')) {
      out.push(
        res('storage_provider', 'FAIL', 'STORAGE_PROVIDER', 'SUPABASE_URL must be an https URL.')
      );
    } else {
      out.push(
        res(
          'storage_provider',
          'PASS',
          'STORAGE_PROVIDER',
          `Supabase Storage bucket "${bucket}" configured.`
        )
      );
    }
    out.push(
      res(
        'storage_bucket_private',
        'WARN',
        'Storage bucket privacy',
        `Bucket "${bucket}" MUST be PRIVATE (KYC documents). Config cannot prove it; run with --network to check, or verify in Supabase > Storage.`
      )
    );
  }

  // --- Rate limiter ---
  if (val(env, 'RATE_LIMIT_PROVIDER') !== 'redis') {
    out.push(
      res(
        'rate_limit',
        'FAIL',
        'RATE_LIMIT_PROVIDER',
        'RATE_LIMIT_PROVIDER is not redis; the in-memory limiter does not work across serverless instances. Set RATE_LIMIT_PROVIDER=redis with Upstash credentials.'
      )
    );
  } else {
    const { missing } = requireAll(env, ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN']);
    out.push(
      missing.length
        ? res(
            'rate_limit',
            'FAIL',
            'RATE_LIMIT_PROVIDER',
            `RATE_LIMIT_PROVIDER=redis but ${missing.join(', ')} not set.`
          )
        : res(
            'rate_limit',
            'PASS',
            'RATE_LIMIT_PROVIDER',
            'Redis (Upstash) rate limiter configured.'
          )
    );
  }

  // --- Web push ---
  {
    const { missing } = requireAll(env, ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT']);
    out.push(
      missing.length
        ? res(
            'vapid',
            'FAIL',
            'VAPID keys',
            `Web push needs all of VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT; missing: ${missing.join(', ')}. Generate with: npx web-push generate-vapid-keys`
          )
        : res('vapid', 'PASS', 'VAPID keys', 'Web push keys set.')
    );
  }

  // --- Legal / support details (shown on legal pages and invoices) ---
  {
    const keys = [
      'NEXT_PUBLIC_LEGAL_BUSINESS_NAME',
      'NEXT_PUBLIC_LEGAL_ADDRESS',
      'NEXT_PUBLIC_SUPPORT_EMAIL',
    ];
    const { missing } = requireAll(env, keys);
    out.push(
      missing.length
        ? res(
            'legal',
            'WARN',
            'Legal and support details',
            `Not set: ${missing.join(', ')}. Legal pages would show placeholders.`
          )
        : res(
            'legal',
            'PASS',
            'Legal and support details',
            'Business name, address and support email set.'
          )
    );
  }

  return out;
}

export interface DatabaseProbe {
  reachable: boolean;
  /** Short error text (already free of credentials). */
  error?: string;
  /** Number of finished rows in _prisma_migrations, or null if it could not be read. */
  appliedMigrations: number | null;
  /** Number of migration folders shipped in prisma/migrations, or null if unknown. */
  expectedMigrations: number | null;
}

export function evaluateDatabaseProbe(p: DatabaseProbe): CheckResult[] {
  if (!p.reachable) {
    return [
      res(
        'database_reachable',
        'FAIL',
        'Database connection',
        `SELECT 1 failed: ${p.error ?? 'unknown error'}. Check DATABASE_URL, firewall/pooler and DATABASE_SSL.`
      ),
    ];
  }
  const out = [res('database_reachable', 'PASS', 'Database connection', 'SELECT 1 succeeded.')];
  if (p.appliedMigrations === null || p.expectedMigrations === null) {
    out.push(
      res(
        'migrations',
        'WARN',
        'Migrations',
        'Could not determine migration state. Run: npx prisma migrate status'
      )
    );
  } else if (p.appliedMigrations < p.expectedMigrations) {
    out.push(
      res(
        'migrations',
        'FAIL',
        'Migrations',
        `${p.expectedMigrations - p.appliedMigrations} migration(s) pending (${p.appliedMigrations} applied of ${p.expectedMigrations}). Run: npx prisma migrate deploy`
      )
    );
  } else if (p.appliedMigrations > p.expectedMigrations) {
    out.push(
      res(
        'migrations',
        'WARN',
        'Migrations',
        `Database has more migrations (${p.appliedMigrations}) than this build (${p.expectedMigrations}); you may be deploying an older build.`
      )
    );
  } else {
    out.push(
      res('migrations', 'PASS', 'Migrations', `All ${p.expectedMigrations} migrations applied.`)
    );
  }
  return out;
}

export interface BucketProbe {
  /** HTTP status of GET {SUPABASE_URL}/storage/v1/bucket/{bucket}, or null for a network failure. */
  httpStatus: number | null;
  /** The bucket's `public` flag when the response could be parsed. */
  isPublic?: boolean;
  error?: string;
}

export function evaluateBucketProbe(bucket: string, p: BucketProbe): CheckResult {
  const id = 'storage_bucket_private';
  const title = 'Storage bucket privacy';
  if (p.httpStatus === null)
    return res(
      id,
      'WARN',
      title,
      `Could not reach Supabase Storage: ${p.error ?? 'network error'}.`
    );
  if (p.httpStatus === 404)
    return res(
      id,
      'FAIL',
      title,
      `Bucket "${bucket}" does not exist. Create it in Supabase > Storage as a PRIVATE bucket.`
    );
  if (p.httpStatus === 401 || p.httpStatus === 403)
    return res(
      id,
      'FAIL',
      title,
      'Supabase rejected the service role key (HTTP ' +
        p.httpStatus +
        '). Check SUPABASE_SERVICE_ROLE_KEY.'
    );
  if (p.httpStatus >= 200 && p.httpStatus < 300) {
    if (p.isPublic === true)
      return res(
        id,
        'FAIL',
        title,
        `Bucket "${bucket}" is PUBLIC. KYC documents must be private: Supabase > Storage > bucket > Edit > turn off Public.`
      );
    if (p.isPublic === false)
      return res(id, 'PASS', title, `Bucket "${bucket}" exists and is private.`);
  }
  return res(
    id,
    'WARN',
    title,
    `Unexpected response (HTTP ${p.httpStatus}) from Supabase Storage; verify the bucket manually.`
  );
}

export function hasFailures(results: CheckResult[]): boolean {
  return results.some((r) => r.status === 'FAIL');
}

export function countByStatus(results: CheckResult[]): Record<CheckStatus, number> {
  const c: Record<CheckStatus, number> = { PASS: 0, WARN: 0, FAIL: 0 };
  for (const r of results) c[r.status] += 1;
  return c;
}

/** Last-resort guard: make sure no configured secret value appears in any result text. */
export function assertNoSecretLeak(results: CheckResult[], env: EnvRecord): string[] {
  const secretKeys = [
    'SESSION_SECRET',
    'CRON_SECRET',
    'RAZORPAY_KEY_SECRET',
    'RAZORPAY_WEBHOOK_SECRET',
    'MSG91_AUTH_KEY',
    'BREVO_API_KEY',
    'RESEND_API_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
    'UPSTASH_REDIS_REST_TOKEN',
    'VAPID_PRIVATE_KEY',
    'DATABASE_URL',
  ];
  const leaks: string[] = [];
  for (const k of secretKeys) {
    const v = val(env, k);
    if (!v || v.length < 6) continue;
    if (results.some((r) => r.message.includes(v) || r.title.includes(v))) leaks.push(k);
  }
  return leaks;
}

export { maskSecret };
