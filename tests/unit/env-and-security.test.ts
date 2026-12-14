import { describe, expect, it } from 'vitest';
import { getEnv } from '@/shared/env';
import { redactSensitiveData } from '@/shared/logger';
import { assertPermission } from '@/shared/auth';
import { ForbiddenError, UnauthorizedError, ValidationError } from '@/shared/errors';
import { validatePrivateDocumentUpload } from '@/shared/storage';

describe('env validation', () => {
  it('accepts valid environment variables', () => {
    const env = getEnv({
      NODE_ENV: 'development',
      APP_ENVIRONMENT: 'demo',
      DATABASE_URL: 'postgresql://user:pass@localhost:5434/driversetu',
      SESSION_SECRET: 'a-very-long-development-session-secret-32-chars',
    });
    expect(env.APP_ENVIRONMENT).toBe('demo');
    expect(env.RAZORPAY_MODE).toBe('test');
  });

  it('rejects missing or non-postgres DATABASE_URL', () => {
    expect(() =>
      getEnv({
        NODE_ENV: 'development',
        DATABASE_URL: 'mysql://localhost:3306/db',
      })
    ).toThrow(/Invalid environment configuration/);
  });

  it('requires SESSION_SECRET in production', () => {
    expect(() =>
      getEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@localhost:5434/driversetu',
      })
    ).toThrow(/SESSION_SECRET is required in production/);
  });
});

describe('logger sensitive-data redaction', () => {
  it('redacts OTPs, passwords, tokens, and identity numbers', () => {
    const sanitized = redactSensitiveData({
      userId: 'usr_123',
      startOtp: '4821',
      password: 'my-secret-password',
      aadhaarNumber: '1234-5678-9012',
      nested: {
        razorpaySecret: 'rzp_secret',
        safeField: 'ok',
      },
    }) as Record<string, unknown>;

    expect(sanitized.userId).toBe('usr_123');
    expect(sanitized.startOtp).toBe('[REDACTED]');
    expect(sanitized.password).toBe('[REDACTED]');
    expect(sanitized.aadhaarNumber).toBe('[REDACTED]');
    expect((sanitized.nested as Record<string, unknown>).razorpaySecret).toBe('[REDACTED]');
    expect((sanitized.nested as Record<string, unknown>).safeField).toBe('ok');
  });
});

describe('authorization & private storage', () => {
  it('enforces RBAC permissions', () => {
    expect(() => assertPermission(null, 'customer:read:self')).toThrow(UnauthorizedError);
    expect(() =>
      assertPermission({ userId: 'd1', role: 'DRIVER', roles: ['DRIVER'] }, 'admin:access')
    ).toThrow(ForbiddenError);
    expect(
      assertPermission({ userId: 'a1', role: 'ADMIN', roles: ['ADMIN'] }, 'admin:access').role
    ).toBe('ADMIN');
  });

  it('validates private KYC document mime types and size', () => {
    expect(() =>
      validatePrivateDocumentUpload({ mimeType: 'application/pdf', sizeBytes: 1024 })
    ).not.toThrow();

    expect(() => validatePrivateDocumentUpload({ mimeType: 'text/html', sizeBytes: 1024 })).toThrow(
      ValidationError
    );

    expect(() =>
      validatePrivateDocumentUpload({ mimeType: 'image/png', sizeBytes: 10 * 1024 * 1024 })
    ).toThrow(ValidationError);
  });
});
