import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { RedisRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { getEnv } from '@/shared/env';
import { AppError, ForbiddenError } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { createS3PresignedUrl } from '@/shared/storage';

describe('Phase 11 security & infrastructure unit tests', () => {
  it('enforces same-origin CSRF checks on state-changing requests', () => {
    const sameOriginReq = new NextRequest('http://localhost:3000/api/auth/login/password', {
      method: 'POST',
      headers: { origin: 'http://localhost:3000' },
    });
    expect(() => assertSameOriginRequest(sameOriginReq)).not.toThrow();

    const badOriginReq = new NextRequest('http://localhost:3000/api/auth/login/password', {
      method: 'POST',
      headers: { origin: 'https://evil.example' },
    });
    expect(() => assertSameOriginRequest(badOriginReq)).toThrow(ForbiddenError);

    const crossSiteReq = new NextRequest('http://localhost:3000/api/bookings', {
      method: 'POST',
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    expect(() => assertSameOriginRequest(crossSiteReq)).toThrow(ForbiddenError);

    const getReq = new NextRequest('http://localhost:3000/api/discovery/drivers', {
      method: 'GET',
      headers: { origin: 'https://other.example' },
    });
    expect(() => assertSameOriginRequest(getReq)).not.toThrow();
  });

  it('fails closed in RedisRateLimiter when Upstash REST is unreachable or errors', async () => {
    const okLimiter = new RedisRateLimiter(
      'https://redis.example.com',
      'token',
      async () =>
        new Response(JSON.stringify([{ result: 1 }, { result: 1 }, { result: 59000 }]), {
          status: 200,
        })
    );
    const okRes = await okLimiter.consume('k1', 5, 60_000);
    expect(okRes.allowed).toBe(true);
    expect(okRes.remaining).toBe(4);

    const downLimiter = new RedisRateLimiter('https://redis.example.com', 'token', async () => {
      throw new Error('ECONNREFUSED');
    });
    await expect(downLimiter.consume('k1', 5, 60_000)).rejects.toBeInstanceOf(AppError);
  });

  it('validates production Redis and S3 environment rules', () => {
    const base = {
      NODE_ENV: 'production',
      APP_ENVIRONMENT: 'production',
      DATABASE_URL: 'postgresql://u:p@localhost:5434/db',
      SESSION_SECRET: 'a-very-long-32-plus-character-secret-key',
    };

    expect(() => getEnv({ ...base, RATE_LIMIT_PROVIDER: 'memory' })).toThrow(
      /RATE_LIMIT_PROVIDER=memory is not permitted/
    );

    expect(() => getEnv({ ...base, RATE_LIMIT_PROVIDER: 'redis' })).toThrow(
      /UPSTASH_REDIS_REST_URL/
    );

    expect(() =>
      getEnv({
        ...base,
        RATE_LIMIT_PROVIDER: 'redis',
        UPSTASH_REDIS_REST_URL: 'https://upstash.example.com',
        UPSTASH_REDIS_REST_TOKEN: 'secret-token',
        STORAGE_PROVIDER: 's3-private',
      })
    ).toThrow(/STORAGE_ACCESS_KEY_ID/);
  });

  it('generates SigV4 presigned URLs for AWS S3 and Cloudflare R2', () => {
    const s3Url = createS3PresignedUrl({
      method: 'PUT',
      bucket: 'driversetu-private-docs',
      region: 'ap-south-1',
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      objectKey: 'private/driving_license/drv1/doc.pdf',
      contentType: 'application/pdf',
      expiresInSeconds: 120,
      now: new Date('2026-11-27T10:00:00.000Z'),
    });

    expect(s3Url).toContain('https://s3.ap-south-1.amazonaws.com/driversetu-private-docs/');
    expect(s3Url).toContain('X-Amz-Algorithm=AWS4-HMAC-SHA256');
    expect(s3Url).toContain('X-Amz-Expires=120');
    expect(s3Url).toContain('X-Amz-Signature=');

    const r2Url = createS3PresignedUrl({
      method: 'GET',
      bucket: 'driversetu-r2',
      region: 'auto',
      endpoint: 'https://account123.r2.cloudflarestorage.com',
      accessKeyId: 'R2ACCESS',
      secretAccessKey: 'R2SECRET',
      objectKey: 'private/identity_proof/drv1/id.png',
    });
    expect(r2Url).toContain('https://account123.r2.cloudflarestorage.com/driversetu-r2/');
  });
});
