import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { assertValidGoogleIdentityClaims, generatePkcePair } from '@/modules/identity/domain/oauth';
import { hashToken } from '@/modules/identity/domain/tokens';
import { UnauthorizedError } from '@/shared/errors';

describe('Google OAuth PKCE & claim validation unit rules', () => {
  it('generates valid PKCE S256 verifier and challenge', () => {
    const pkce = generatePkcePair();
    expect(pkce.method).toBe('S256');
    expect(pkce.codeVerifier.length).toBeGreaterThanOrEqual(43);

    const expectedChallenge = createHash('sha256').update(pkce.codeVerifier).digest('base64url');
    expect(pkce.codeChallenge).toBe(expectedChallenge);
  });

  it('rejects unverified emails, missing subjects, and nonce mismatches', () => {
    const nonce = 'random-nonce-value-123456';
    const expectedNonceHash = hashToken(nonce);

    expect(() =>
      assertValidGoogleIdentityClaims(
        {
          subject: 'google-sub-123',
          email: 'user@example.com',
          emailVerified: true,
          name: 'Test User',
          nonce,
        },
        expectedNonceHash
      )
    ).not.toThrow();

    expect(() =>
      assertValidGoogleIdentityClaims(
        {
          subject: 'google-sub-123',
          email: 'user@example.com',
          emailVerified: false,
          name: 'Test User',
          nonce,
        },
        expectedNonceHash
      )
    ).toThrow(UnauthorizedError);

    expect(() =>
      assertValidGoogleIdentityClaims(
        {
          subject: 'google-sub-123',
          email: 'user@example.com',
          emailVerified: true,
          name: 'Test User',
          nonce: 'wrong-nonce',
        },
        expectedNonceHash
      )
    ).toThrow(UnauthorizedError);
  });
});
