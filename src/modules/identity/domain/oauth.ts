import { createHash, randomBytes } from 'node:crypto';
import { hashToken } from '@/modules/identity/domain/tokens';
import { UnauthorizedError } from '@/shared/errors';

export interface VerifiedGoogleIdentity {
  subject: string;
  email: string;
  emailVerified: boolean;
  name: string;
  nonce?: string;
}

export function generatePkcePair(): {
  codeVerifier: string;
  codeChallenge: string;
  method: 'S256';
} {
  const codeVerifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
  return { codeVerifier, codeChallenge, method: 'S256' };
}

export function assertValidGoogleIdentityClaims(
  identity: VerifiedGoogleIdentity,
  expectedNonceHash: string
): void {
  if (!identity.subject || identity.subject.trim().length === 0) {
    throw new UnauthorizedError('Google identity is missing subject claim');
  }
  if (!identity.email || !identity.emailVerified) {
    throw new UnauthorizedError('Google account email must be verified');
  }
  if (!identity.nonce || hashToken(identity.nonce) !== expectedNonceHash) {
    throw new UnauthorizedError('Invalid OAuth nonce');
  }
}
