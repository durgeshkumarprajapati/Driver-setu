import { describe, expect, it } from 'vitest';
import {
  isSafeRelativeRedirect,
  normalizeEmail,
  normalizeIndianMobile,
} from '@/modules/identity/domain/identifiers';
import { hashPassword, verifyPassword } from '@/modules/identity/domain/password';
import {
  constantTimeEqualHex,
  generateOpaqueToken,
  generateSixDigitOtp,
  hashOtpCode,
  hashToken,
} from '@/modules/identity/domain/tokens';
import { passwordComplexitySchema } from '@/modules/identity/validation/schemas';
import { assertRole, assertSelfOrPermission } from '@/shared/auth';
import { ForbiddenError, ValidationError } from '@/shared/errors';

describe('identity domain security primitives', () => {
  it('hashes and verifies passwords with Argon2id', async () => {
    const hash = await hashPassword('StrongPass123');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, 'StrongPass123')).toBe(true);
    expect(await verifyPassword(hash, 'WrongPass123')).toBe(false);
    expect(await verifyPassword(null, 'AnyPass123')).toBe(false);
  });

  it('generates 6-digit OTPs and hashes them deterministically with salt', () => {
    const otp = generateSixDigitOtp();
    expect(otp).toMatch(/^\d{6}$/);

    const h1 = hashOtpCode(otp, 'salt-a');
    const h2 = hashOtpCode(otp, 'salt-a');
    const h3 = hashOtpCode('000000', 'salt-a');
    expect(constantTimeEqualHex(h1, h2)).toBe(true);
    expect(constantTimeEqualHex(h1, h3)).toBe(false);
  });

  it('generates opaque session tokens and SHA-256 hashes', () => {
    const raw = generateOpaqueToken();
    expect(raw.length).toBeGreaterThanOrEqual(40);
    const hashed = hashToken(raw);
    expect(hashed).toHaveLength(64);
    expect(hashed).not.toBe(raw);
  });

  it('normalizes Indian mobile numbers and emails', () => {
    expect(normalizeIndianMobile('9876543210')).toBe('+919876543210');
    expect(normalizeIndianMobile('+91 98765 43210')).toBe('+919876543210');
    expect(() => normalizeIndianMobile('1234567890')).toThrow(ValidationError);
    expect(normalizeEmail('  User@Example.COM ')).toBe('user@example.com');
  });

  it('validates safe relative redirects and password complexity', () => {
    expect(isSafeRelativeRedirect('/customer')).toBe(true);
    expect(isSafeRelativeRedirect('//evil.com')).toBe(false);
    expect(isSafeRelativeRedirect('https://evil.com')).toBe(false);

    expect(passwordComplexitySchema.safeParse('Weak1').success).toBe(false);
    expect(passwordComplexitySchema.safeParse('StrongPass1').success).toBe(true);
  });

  it('enforces self-or-permission and role checks', () => {
    const customer = { userId: 'u1', role: 'CUSTOMER' as const, roles: ['CUSTOMER' as const] };
    expect(assertSelfOrPermission(customer, 'u1', 'identity:manage').userId).toBe('u1');
    expect(() => assertSelfOrPermission(customer, 'u2', 'identity:manage')).toThrow(ForbiddenError);
    expect(() => assertRole(customer, 'ADMIN')).toThrow(ForbiddenError);
  });
});

import { getPortalHomePath } from '../../src/modules/identity/domain/portal-home';

describe('portal home routing', () => {
  it('sends each role to its own dashboard, with ADMIN > DRIVER > CUSTOMER priority', () => {
    expect(getPortalHomePath(['CUSTOMER'])).toBe('/customer');
    expect(getPortalHomePath(['DRIVER'])).toBe('/driver');
    expect(getPortalHomePath(['ADMIN'])).toBe('/admin');
    expect(getPortalHomePath(['CUSTOMER', 'DRIVER'])).toBe('/driver');
    expect(getPortalHomePath(['CUSTOMER', 'DRIVER', 'ADMIN'])).toBe('/admin');
    expect(getPortalHomePath([])).toBeNull();
  });
});
