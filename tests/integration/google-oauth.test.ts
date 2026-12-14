import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  getLinkedGoogleAccount,
  handleGoogleOAuthCallback,
  initiateGoogleOAuthFlow,
  registerCustomer,
  testGoogleOAuthProvider,
  unlinkGoogleAccount,
  validateSessionToken,
} from '@/modules/identity';
import { prisma } from '@/shared/database/prisma';
import { resetEnvCacheForTesting } from '@/shared/env';
import { ConflictError, UnauthorizedError } from '@/shared/errors';

describe('Google OAuth & account linking integration (PostgreSQL)', () => {
  const testEmails = ['oauth.new@example.com', 'oauth.existing@example.com'];
  const prevProvider = process.env['GOOGLE_OAUTH_PROVIDER'];

  async function cleanup() {
    testGoogleOAuthProvider.clear();
    await prisma.oAuthStateChallenge.deleteMany({});
    await prisma.user.deleteMany({
      where: {
        OR: [{ normalizedEmail: { in: testEmails } }, { normalizedMobile: '+919900660001' }],
      },
    });
  }

  beforeEach(async () => {
    process.env['GOOGLE_OAUTH_PROVIDER'] = 'test';
    resetEnvCacheForTesting();
    await cleanup();
  });

  afterAll(async () => {
    await cleanup();
    if (prevProvider === undefined) {
      delete process.env['GOOGLE_OAUTH_PROVIDER'];
    } else {
      process.env['GOOGLE_OAUTH_PROVIDER'] = prevProvider;
    }
    resetEnvCacheForTesting();
  });

  it('registers new Google customer, creates session, prevents state replay & browser mismatch', async () => {
    const init = await initiateGoogleOAuthFlow({ purpose: 'SIGN_IN', locale: 'en' });
    const url = new URL(init.authorizationUrl);
    const state = url.searchParams.get('state')!;
    const testCode = url.searchParams.get('code')!;
    const nonce = testCode.replace('test_code_', '');

    testGoogleOAuthProvider.registerTestCode(testCode, {
      subject: 'google_sub_new_001',
      email: 'oauth.new@example.com',
      emailVerified: true,
      name: 'Google New Customer',
      nonce,
    });

    // Cross-browser binding mismatch rejected
    await expect(
      handleGoogleOAuthCallback({
        code: testCode,
        state,
        browserBindingToken: 'wrong-browser-cookie',
      })
    ).rejects.toThrow(UnauthorizedError);

    // Valid callback succeeds and issues opaque DriverSetu session
    const init2 = await initiateGoogleOAuthFlow({ purpose: 'SIGN_IN', locale: 'en' });
    const url2 = new URL(init2.authorizationUrl);
    const state2 = url2.searchParams.get('state')!;
    const code2 = url2.searchParams.get('code')!;
    const nonce2 = code2.replace('test_code_', '');

    testGoogleOAuthProvider.registerTestCode(code2, {
      subject: 'google_sub_new_001',
      email: 'oauth.new@example.com',
      emailVerified: true,
      name: 'Google New Customer',
      nonce: nonce2,
    });

    const result = await handleGoogleOAuthCallback({
      code: code2,
      state: state2,
      browserBindingToken: init2.browserBindingToken,
    });

    expect(result.purpose).toBe('SIGN_IN');
    expect(result.session?.rawToken).toBeDefined();
    const session = await validateSessionToken(result.session!.rawToken);
    expect(session?.roles).toEqual(['CUSTOMER']);

    // State replay rejected
    await expect(
      handleGoogleOAuthCallback({
        code: code2,
        state: state2,
        browserBindingToken: init2.browserBindingToken,
      })
    ).rejects.toThrow(UnauthorizedError);

    // Google-only user without password/mobile cannot unlink Google (prevents lockout)
    await expect(unlinkGoogleAccount(session!.userId)).rejects.toThrow(ConflictError);
  });

  it('prevents email-based auto-linking takeover and supports authenticated link/unlink', async () => {
    const existing = await registerCustomer({
      fullName: 'Existing Password Customer',
      mobileNumber: '+919900660001',
      email: 'oauth.existing@example.com',
      password: 'Password123',
      preferredLocale: 'en',
    });

    // Unauthenticated Google Sign-In with existing email must NOT auto-link!
    const signInInit = await initiateGoogleOAuthFlow({ purpose: 'SIGN_IN', locale: 'en' });
    const signInUrl = new URL(signInInit.authorizationUrl);
    const signInState = signInUrl.searchParams.get('state')!;
    const signInCode = signInUrl.searchParams.get('code')!;

    testGoogleOAuthProvider.registerTestCode(signInCode, {
      subject: 'google_sub_existing_001',
      email: 'oauth.existing@example.com',
      emailVerified: true,
      name: 'Existing Password Customer',
      nonce: signInCode.replace('test_code_', ''),
    });

    await expect(
      handleGoogleOAuthCallback({
        code: signInCode,
        state: signInState,
        browserBindingToken: signInInit.browserBindingToken,
      })
    ).rejects.toThrow(ConflictError);

    // Authenticated linking succeeds
    const linkInit = await initiateGoogleOAuthFlow({
      purpose: 'LINK',
      userId: existing.user.id,
      locale: 'en',
    });
    const linkUrl = new URL(linkInit.authorizationUrl);
    const linkState = linkUrl.searchParams.get('state')!;
    const linkCode = linkUrl.searchParams.get('code')!;

    testGoogleOAuthProvider.registerTestCode(linkCode, {
      subject: 'google_sub_existing_001',
      email: 'oauth.existing@example.com',
      emailVerified: true,
      name: 'Existing Password Customer',
      nonce: linkCode.replace('test_code_', ''),
    });

    const linkResult = await handleGoogleOAuthCallback({
      code: linkCode,
      state: linkState,
      browserBindingToken: linkInit.browserBindingToken,
    });
    expect(linkResult.purpose).toBe('LINK');

    const status = await getLinkedGoogleAccount(existing.user.id);
    expect(status).toEqual({ linked: true, providerEmail: 'oauth.existing@example.com' });

    // Unlink succeeds because user has a password
    await unlinkGoogleAccount(existing.user.id);
    const afterUnlink = await getLinkedGoogleAccount(existing.user.id);
    expect(afterUnlink.linked).toBe(false);
  });
});
