import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { LEGAL_VERSION } from '@/config/legal';
import { registerCustomer, registerDriver } from '@/modules/identity';
import { prisma } from '@/shared/database/prisma';

describe('terms acceptance is recorded at sign-up (PostgreSQL)', () => {
  const mobiles = ['+919900770001', '+919900770002'];
  const cleanup = () => prisma.user.deleteMany({ where: { normalizedMobile: { in: mobiles } } });
  beforeEach(cleanup);
  afterAll(cleanup);

  it('stores the acceptance time and version for customers and drivers', async () => {
    const before = Date.now();
    const c = await registerCustomer({
      fullName: 'Terms Customer',
      mobileNumber: mobiles[0]!,
      password: 'Password123',
      preferredLocale: 'en',
      acceptedTermsVersion: LEGAL_VERSION,
    });
    const d = await registerDriver({
      fullName: 'Terms Driver',
      mobileNumber: mobiles[1]!,
      password: 'Password123',
      preferredLocale: 'en',
      acceptedTermsVersion: LEGAL_VERSION,
    });
    for (const u of [c.user, d.user]) {
      const row = await prisma.user.findUniqueOrThrow({
        where: { id: u.id },
        select: { termsAcceptedAt: true, termsVersion: true },
      });
      expect(row.termsVersion).toBe(LEGAL_VERSION);
      expect(row.termsAcceptedAt!.getTime()).toBeGreaterThanOrEqual(before - 1000);
    }
  });
});
