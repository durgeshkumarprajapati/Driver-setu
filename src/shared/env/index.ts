import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_ENVIRONMENT: z.enum(['demo', 'production']).default('demo'),
  NEXT_PUBLIC_APP_NAME: z.string().min(1).default('DriverSetu'),
  NEXT_PUBLIC_APP_URL: z.string().url().default('http://localhost:3000'),
  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL is required')
    .refine(
      (val) => val.startsWith('postgres://') || val.startsWith('postgresql://'),
      'DATABASE_URL must be a valid PostgreSQL connection string'
    ),
  // TLS to PostgreSQL: unset = off for localhost, verified for remote hosts. Supabase: no-verify, or verify + DATABASE_SSL_CA.
  DATABASE_SSL: z.enum(['disable', 'verify', 'no-verify']).optional(),
  DATABASE_SSL_CA: z.string().min(1).optional(),
  // Max connections each server instance opens. Default: 2 on Vercel (many short-lived instances share
  // the database pooler's small client limit), 10 elsewhere.
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(20).optional(),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters').optional(),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  OTP_PROVIDER: z.enum(['test', 'msg91']).default('test'),
  MSG91_AUTH_KEY: z.string().min(1).optional(),
  MSG91_OTP_TEMPLATE_ID: z.string().min(1).optional(),
  MSG91_OTP_VARIABLE: z.string().min(1).default('OTP'),
  OTP_TTL_SECONDS: z.coerce.number().int().min(60).max(900).default(300),
  EMAIL_PROVIDER: z.enum(['test', 'brevo', 'resend']).default('test'),
  EMAIL_FROM_ADDRESS: z.string().email().optional(),
  EMAIL_FROM_NAME: z.string().min(1).default('DriverSetu'),
  BREVO_API_KEY: z.string().min(1).optional(),
  RESEND_API_KEY: z.string().min(1).optional(),
  RATE_LIMIT_PROVIDER: z.enum(['memory', 'redis']).default('memory'),
  UPSTASH_REDIS_REST_URL: z.string().url().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().min(1).optional(),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  STORAGE_PROVIDER: z
    .enum(['local-private', 'supabase-private', 's3-private', 'gcs-private'])
    .default('local-private'),
  STORAGE_BUCKET: z.string().min(1).default('driversetu-private-docs'),
  STORAGE_REGION: z.string().min(1).default('ap-south-1'),
  STORAGE_ENDPOINT: z.string().url().optional(),
  STORAGE_ACCESS_KEY_ID: z.string().optional(),
  STORAGE_SECRET_ACCESS_KEY: z.string().optional(),
  // Supabase Storage (private bucket) for KYC files. Server-side only: the service-role key must never reach the browser.
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20).optional(),
  SUPABASE_STORAGE_BUCKET: z.string().min(1).default('kyc-documents'),
  // Driver ETA = straight-line distance x 1.3 road factor / this average speed.
  ETA_AVG_SPEED_KMPH: z.coerce.number().min(5).max(80).default(25),
  RAZORPAY_MODE: z.enum(['test', 'live']).default('test'),
  // Optional: when unset, Razorpay is used if RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are both set, otherwise the
  // built-in test provider. Set explicitly to force one.
  PAYMENT_PROVIDER: z.enum(['test', 'razorpay']).optional(),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  GOOGLE_OAUTH_PROVIDER: z.enum(['google', 'test']).default('google'),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: z.string().url().optional(),
  // Web Push (VAPID). All three must be set to enable browser push; see docs/WEB_PUSH.md.
  VAPID_PUBLIC_KEY: z.string().min(1).optional(),
  VAPID_PRIVATE_KEY: z.string().min(1).optional(),
  VAPID_SUBJECT: z.string().min(1).optional(),
  // Shared secret for scheduled jobs (Vercel Cron sends it as `Authorization: Bearer <CRON_SECRET>`).
  CRON_SECRET: z.string().min(16).optional(),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

/**
 * Validates and returns the central server environment configuration.
 * Throws a descriptive error if required variables are missing or malformed.
 */
export function getEnv(source: Record<string, string | undefined> = process.env): AppEnv {
  if (source === process.env && cachedEnv) {
    return cachedEnv;
  }

  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }

  // Payment provider: auto-select Razorpay when credentials are present.
  if (!parsed.data.PAYMENT_PROVIDER) {
    parsed.data.PAYMENT_PROVIDER =
      parsed.data.RAZORPAY_KEY_ID && parsed.data.RAZORPAY_KEY_SECRET ? 'razorpay' : 'test';
  }
  if (parsed.data.PAYMENT_PROVIDER === 'razorpay') {
    const {
      RAZORPAY_KEY_ID: keyId,
      RAZORPAY_KEY_SECRET: keySecret,
      RAZORPAY_MODE: mode,
    } = parsed.data;
    if (!keyId || !keySecret) {
      throw new Error(
        'Invalid environment configuration: RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are required when PAYMENT_PROVIDER=razorpay'
      );
    }
    const keyMode = keyId.startsWith('rzp_live_')
      ? 'live'
      : keyId.startsWith('rzp_test_')
        ? 'test'
        : null;
    if (!keyMode) {
      throw new Error(
        'Invalid environment configuration: RAZORPAY_KEY_ID must start with rzp_test_ or rzp_live_'
      );
    }
    if (keyMode !== mode) {
      throw new Error(
        `Invalid environment configuration: RAZORPAY_KEY_ID is a ${keyMode}-mode key but RAZORPAY_MODE=${mode}`
      );
    }
    if (mode === 'live' && parsed.data.APP_ENVIRONMENT !== 'production') {
      throw new Error(
        'Invalid environment configuration: live Razorpay keys are only permitted when APP_ENVIRONMENT=production'
      );
    }
  }

  if (parsed.data.OTP_PROVIDER === 'msg91') {
    if (!parsed.data.MSG91_AUTH_KEY || !parsed.data.MSG91_OTP_TEMPLATE_ID) {
      throw new Error(
        'Invalid environment configuration: MSG91_AUTH_KEY and MSG91_OTP_TEMPLATE_ID are required when OTP_PROVIDER=msg91'
      );
    }
  }

  if (parsed.data.EMAIL_PROVIDER !== 'test') {
    const keyName = parsed.data.EMAIL_PROVIDER === 'brevo' ? 'BREVO_API_KEY' : 'RESEND_API_KEY';
    if (!parsed.data[keyName] || !parsed.data.EMAIL_FROM_ADDRESS) {
      throw new Error(
        `Invalid environment configuration: ${keyName} and EMAIL_FROM_ADDRESS are required when EMAIL_PROVIDER=${parsed.data.EMAIL_PROVIDER}`
      );
    }
  }

  if (parsed.data.NODE_ENV === 'production' && !parsed.data.SESSION_SECRET) {
    throw new Error('Invalid environment configuration: SESSION_SECRET is required in production');
  }

  if (parsed.data.RATE_LIMIT_PROVIDER === 'redis') {
    if (!parsed.data.UPSTASH_REDIS_REST_URL || !parsed.data.UPSTASH_REDIS_REST_TOKEN) {
      throw new Error(
        'Invalid environment configuration: UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are required when RATE_LIMIT_PROVIDER=redis'
      );
    }
  }

  if (
    parsed.data.NODE_ENV === 'production' &&
    parsed.data.APP_ENVIRONMENT === 'production' &&
    parsed.data.RATE_LIMIT_PROVIDER === 'memory'
  ) {
    throw new Error(
      'Invalid environment configuration: RATE_LIMIT_PROVIDER=memory is not permitted in commercial production'
    );
  }

  if (parsed.data.STORAGE_PROVIDER === 's3-private') {
    if (!parsed.data.STORAGE_ACCESS_KEY_ID || !parsed.data.STORAGE_SECRET_ACCESS_KEY) {
      throw new Error(
        'Invalid environment configuration: STORAGE_ACCESS_KEY_ID and STORAGE_SECRET_ACCESS_KEY are required when STORAGE_PROVIDER=s3-private'
      );
    }
  }

  if (source === process.env) {
    cachedEnv = parsed.data;
  }

  return parsed.data;
}

export function resetEnvCacheForTesting(): void {
  cachedEnv = null;
}
