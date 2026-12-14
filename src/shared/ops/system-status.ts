import {
  resolvePaymentProvider,
  runProductionChecks,
  type CheckStatus,
  type EnvRecord,
} from './production-checks';

/** LIVE = real provider fully configured; TEST = built-in/test/in-memory; UNCONFIGURED = feature off; INVALID = half configured. */
export type ProviderState = 'LIVE' | 'TEST' | 'UNCONFIGURED' | 'INVALID';

export interface ProviderStatus {
  id: 'payments' | 'sms' | 'email' | 'storage' | 'rateLimiter' | 'push' | 'cron';
  state: ProviderState;
  /** Non-secret machine value, e.g. "razorpay/live". */
  detail: string;
}

export interface SystemStatus {
  environment: 'demo' | 'production';
  providers: ProviderStatus[];
  checks: { id: string; status: CheckStatus }[];
  summary: Record<CheckStatus, number>;
}

function has(env: EnvRecord, key: string): boolean {
  return Boolean(env[key]?.trim());
}

/** Build the admin system status from an env record. Contains no secret values. */
export function buildSystemStatus(env: EnvRecord): SystemStatus {
  const payments = resolvePaymentProvider(env);
  const mode = env['RAZORPAY_MODE'] === 'live' ? 'live' : 'test';
  const keyId = env['RAZORPAY_KEY_ID']?.trim() ?? '';
  const paymentsState: ProviderState =
    payments !== 'razorpay'
      ? 'TEST'
      : !has(env, 'RAZORPAY_KEY_SECRET') || (mode === 'live' && !keyId.startsWith('rzp_live_'))
        ? 'INVALID'
        : mode === 'live'
          ? 'LIVE'
          : 'TEST';

  const otp = env['OTP_PROVIDER']?.trim();
  const smsState: ProviderState =
    otp === 'msg91'
      ? has(env, 'MSG91_AUTH_KEY') && has(env, 'MSG91_OTP_TEMPLATE_ID')
        ? 'LIVE'
        : 'INVALID'
      : 'TEST';

  const email = env['EMAIL_PROVIDER']?.trim();
  const emailKey = email === 'brevo' ? 'BREVO_API_KEY' : 'RESEND_API_KEY';
  const emailState: ProviderState =
    email === 'brevo' || email === 'resend'
      ? has(env, emailKey) && has(env, 'EMAIL_FROM_ADDRESS')
        ? 'LIVE'
        : 'INVALID'
      : 'TEST';

  const storage = env['STORAGE_PROVIDER']?.trim();
  const storageState: ProviderState =
    storage === 'supabase-private'
      ? has(env, 'SUPABASE_URL') && has(env, 'SUPABASE_SERVICE_ROLE_KEY')
        ? 'LIVE'
        : 'INVALID'
      : storage === 's3-private' || storage === 'gcs-private'
        ? 'LIVE'
        : 'TEST';

  const rl = env['RATE_LIMIT_PROVIDER']?.trim();
  const rlState: ProviderState =
    rl === 'redis'
      ? has(env, 'UPSTASH_REDIS_REST_URL') && has(env, 'UPSTASH_REDIS_REST_TOKEN')
        ? 'LIVE'
        : 'INVALID'
      : 'TEST';

  const vapidCount = ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'].filter((k) =>
    has(env, k)
  ).length;
  const pushState: ProviderState =
    vapidCount === 3 ? 'LIVE' : vapidCount === 0 ? 'UNCONFIGURED' : 'INVALID';

  const cron = env['CRON_SECRET']?.trim() ?? '';
  const cronState: ProviderState = cron.length >= 16 ? 'LIVE' : cron ? 'INVALID' : 'UNCONFIGURED';

  const checks = runProductionChecks(env).map(({ id, status }) => ({ id, status }));
  const summary: Record<CheckStatus, number> = { PASS: 0, WARN: 0, FAIL: 0 };
  for (const c of checks) summary[c.status] += 1;

  return {
    environment: env['APP_ENVIRONMENT'] === 'production' ? 'production' : 'demo',
    providers: [
      { id: 'payments', state: paymentsState, detail: `${payments}/${mode}` },
      { id: 'sms', state: smsState, detail: otp === 'msg91' ? 'msg91' : 'test' },
      {
        id: 'email',
        state: emailState,
        detail: email === 'brevo' || email === 'resend' ? email : 'test',
      },
      { id: 'storage', state: storageState, detail: storage ?? 'local-private' },
      { id: 'rateLimiter', state: rlState, detail: rl === 'redis' ? 'redis' : 'memory' },
      { id: 'push', state: pushState, detail: pushState === 'LIVE' ? 'vapid' : 'none' },
      {
        id: 'cron',
        state: cronState,
        detail: cronState === 'LIVE' ? 'secret set' : 'secret missing',
      },
    ],
    checks,
    summary,
  };
}
