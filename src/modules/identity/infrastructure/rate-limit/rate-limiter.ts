import { getEnv } from '@/shared/env';
import { AppError } from '@/shared/errors';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  consume(key: string, limit: number, windowMs: number): Promise<RateLimitResult>;
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

/**
 * Single-instance in-memory rate limiter for local development and tests.
 * Commercial multi-instance deployments must configure RATE_LIMIT_PROVIDER=redis.
 */
export class InMemoryRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, BucketEntry>();

  async consume(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
    const now = Date.now();
    const existing = this.buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      return {
        allowed: true,
        remaining: Math.max(0, limit - 1),
        retryAfterSeconds: Math.ceil(windowMs / 1000),
      };
    }

    if (existing.count >= limit) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, limit - existing.count),
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  public clear(): void {
    this.buckets.clear();
  }
}

/**
 * Serverless-compatible distributed rate limiter backed by Upstash Redis REST API.
 * Fails closed when Redis is unreachable or misconfigured — never falls back to memory.
 */
export class RedisRateLimiter implements RateLimiter {
  constructor(
    private readonly restUrl: string,
    private readonly restToken: string,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  async consume(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
    const namespacedKey = `ds:rl:${key}`;
    const pipeline = [
      ['INCR', namespacedKey],
      ['PEXPIRE', namespacedKey, String(windowMs), 'NX'],
      ['PTTL', namespacedKey],
    ];

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.restUrl.replace(/\/$/, '')}/pipeline`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.restToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(pipeline),
        cache: 'no-store',
      });
    } catch {
      throw new AppError(
        'INTERNAL_ERROR',
        'Rate limiting service unavailable; failing closed for security.',
        503
      );
    }

    if (!response.ok) {
      throw new AppError('INTERNAL_ERROR', 'Distributed rate limiter rejected request.', 503);
    }

    const data = (await response.json().catch(() => null)) as Array<{
      result?: number;
      error?: string;
    }> | null;

    if (!Array.isArray(data) || typeof data[0]?.result !== 'number') {
      throw new AppError('INTERNAL_ERROR', 'Malformed distributed rate limiter response.', 503);
    }

    const currentCount = data[0].result;
    const pttlMs =
      typeof data[2]?.result === 'number' && data[2].result > 0 ? data[2].result : windowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil(pttlMs / 1000));

    if (currentCount > limit) {
      return { allowed: false, remaining: 0, retryAfterSeconds };
    }

    return {
      allowed: true,
      remaining: Math.max(0, limit - currentCount),
      retryAfterSeconds,
    };
  }
}

export const inMemoryRateLimiter = new InMemoryRateLimiter();

export function getRateLimiter(): RateLimiter {
  const env = getEnv();
  if (env.RATE_LIMIT_PROVIDER === 'redis') {
    if (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN) {
      throw new AppError(
        'INTERNAL_ERROR',
        'Redis rate limiter is enabled but UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN are missing.',
        500
      );
    }
    return new RedisRateLimiter(env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN);
  }
  return inMemoryRateLimiter;
}

/**
 * Test-suite escape hatch: the browser suite registers dozens of accounts from one IP inside a
 * minute. Playwright's web server sets E2E_RELAX_RATE_LIMITS=1; it is ignored in production and
 * on Vercel, so real limits never change.
 */
export function effectiveLimit(limit: number): number {
  const relaxed =
    process.env['E2E_RELAX_RATE_LIMITS'] === '1' &&
    process.env['NODE_ENV'] !== 'development' &&
    process.env['APP_ENVIRONMENT'] !== 'production' &&
    !process.env['VERCEL'];
  return relaxed ? limit * 100 : limit;
}
