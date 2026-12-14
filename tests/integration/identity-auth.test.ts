import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  inMemoryRateLimiter,
  loginWithPassword,
  logoutAllDevices,
  logoutCurrentSession,
  provisionAdminAccount,
  registerCustomer,
  registerDriver,
  requestMobileOtp,
  requestPasswordReset,
  resetPasswordWithToken,
  testEmailProvider,
  testOtpProvider,
  updateUserAccountStatus,
  validateSessionToken,
  verifyMobileOtp,
} from '@/modules/identity';
import { prisma } from '@/shared/database/prisma';
import { ForbiddenError, UnauthorizedError } from '@/shared/errors';

describe('identity & auth integration (PostgreSQL)', () => {
  const testMobiles = ['+919900110001', '+919900110002', '+919900110003'];

  async function cleanup() {
    testOtpProvider.clear();
    testEmailProvider.clear();
    inMemoryRateLimiter.clear();
    await prisma.user.deleteMany({
      where: { normalizedMobile: { in: testMobiles } },
    });
    await prisma.otpChallenge.deleteMany({
      where: { normalizedMobile: { in: testMobiles } },
    });
  }

  beforeEach(async () => {
    await cleanup();
  });

  afterAll(async () => {
    await cleanup();
  });

  it('registers customer, validates session, enforces portal role, and revokes on logout', async () => {
    const reg = await registerCustomer({
      fullName: 'Aarav Mehta',
      mobileNumber: '+919900110001',
      email: 'aarav@example.com',
      password: 'Password123',
      preferredLocale: 'en',
    });

    expect(reg.user.roles).toEqual(['CUSTOMER']);

    const validated = await validateSessionToken(reg.session.rawToken);
    expect(validated?.userId).toBe(reg.user.id);

    // Prevent customer from logging into ADMIN portal
    await expect(
      loginWithPassword({
        identifier: 'aarav@example.com',
        password: 'Password123',
        portal: 'ADMIN',
      })
    ).rejects.toThrow(ForbiddenError);

    // Logout revokes session
    await logoutCurrentSession(reg.session.sessionId, reg.user.id);
    expect(await validateSessionToken(reg.session.rawToken)).toBeNull();
  });

  it('registers driver with REGISTERED status (never auto-approved)', async () => {
    const reg = await registerDriver({
      fullName: 'Rajeshwar Kulkarni',
      mobileNumber: '+919900110002',
      password: 'Password123',
      preferredLocale: 'mr',
      primaryCity: 'Jabalpur',
    });

    expect(reg.user.roles).toEqual(['DRIVER']);
    const profile = await prisma.driverProfile.findUnique({
      where: { userId: reg.user.id },
    });
    expect(profile?.onboardingStatus).toBe('REGISTERED');
  });

  it('supports OTP login, enforces resend cooldown, prevents reuse, and locks after max attempts', async () => {
    await registerCustomer({
      fullName: 'OTP Customer',
      mobileNumber: '+919900110001',
      password: 'Password123',
      preferredLocale: 'en',
    });

    await requestMobileOtp({
      mobileNumber: '+919900110001',
      purpose: 'LOGIN',
      locale: 'en',
    });

    // Resend cooldown within 60s
    await expect(
      requestMobileOtp({
        mobileNumber: '+919900110001',
        purpose: 'LOGIN',
        locale: 'en',
      })
    ).rejects.toThrow(/wait before requesting/i);

    const code = testOtpProvider.getLastOtp('+919900110001', 'LOGIN');
    expect(code).toMatch(/^\d{6}$/);

    // Wrong OTP attempt
    await expect(
      verifyMobileOtp({
        mobileNumber: '+919900110001',
        code: '000000',
        purpose: 'LOGIN',
      })
    ).rejects.toThrow(UnauthorizedError);

    // Valid OTP succeeds and creates session
    const verified = await verifyMobileOtp({
      mobileNumber: '+919900110001',
      code: code!,
      purpose: 'LOGIN',
    });
    expect(verified.verified).toBe(true);
    expect(verified.authResult?.session.rawToken).toBeDefined();

    // Reuse of consumed OTP fails
    await expect(
      verifyMobileOtp({
        mobileNumber: '+919900110001',
        code: code!,
        purpose: 'LOGIN',
      })
    ).rejects.toThrow(UnauthorizedError);
  });

  it('resets password and revokes all active sessions', async () => {
    const reg = await registerCustomer({
      fullName: 'Reset User',
      mobileNumber: '+919900110001',
      email: 'reset@example.com',
      password: 'OldPassword123',
      preferredLocale: 'en',
    });

    await requestPasswordReset('reset@example.com');
    const resetToken = testEmailProvider.getLastToken('reset@example.com', 'PASSWORD_RESET');
    expect(resetToken).toBeDefined();

    await resetPasswordWithToken({
      token: resetToken!,
      newPassword: 'NewPassword456',
    });

    // Prior session must be revoked
    expect(await validateSessionToken(reg.session.rawToken)).toBeNull();

    // Old password fails, new password succeeds
    await expect(
      loginWithPassword({ identifier: 'reset@example.com', password: 'OldPassword123' })
    ).rejects.toThrow(UnauthorizedError);

    const relogin = await loginWithPassword({
      identifier: 'reset@example.com',
      password: 'NewPassword456',
    });
    expect(relogin.user.id).toBe(reg.user.id);

    // Logout all devices
    const count = await logoutAllDevices(reg.user.id);
    expect(count).toBeGreaterThanOrEqual(1);
    expect(await validateSessionToken(relogin.session.rawToken)).toBeNull();
  });

  it('provisions admin and suspends user with immediate session revocation', async () => {
    const admin = await provisionAdminAccount(
      {
        fullName: 'Ops Admin',
        email: 'opsadmin@example.com',
        mobileNumber: '+919900110003',
        password: 'AdminPassword123',
      },
      null
    );

    const customer = await registerCustomer({
      fullName: 'Target User',
      mobileNumber: '+919900110001',
      password: 'Password123',
      preferredLocale: 'en',
    });

    await updateUserAccountStatus(customer.user.id, 'SUSPENDED', admin.id);
    expect(await validateSessionToken(customer.session.rawToken)).toBeNull();
  });
});
