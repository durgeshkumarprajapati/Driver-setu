import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { VerifiedGoogleIdentity } from '@/modules/identity/domain/oauth';
import { getEnv } from '@/shared/env';
import { AppError, UnauthorizedError } from '@/shared/errors';

export interface GoogleOAuthProvider {
  readonly name: 'google' | 'test';
  buildAuthorizationUrl(params: { state: string; nonce: string; codeChallenge: string }): string;
  exchangeCodeAndVerifyIdToken(params: {
    code: string;
    codeVerifier: string;
  }): Promise<VerifiedGoogleIdentity>;
}

const GOOGLE_JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

export class LiveGoogleOAuthProvider implements GoogleOAuthProvider {
  public readonly name = 'google' as const;

  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
    private readonly redirectUri: string
  ) {}

  buildAuthorizationUrl(params: { state: string; nonce: string; codeChallenge: string }): string {
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('client_id', this.clientId);
    url.searchParams.set('redirect_uri', this.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('state', params.state);
    url.searchParams.set('nonce', params.nonce);
    url.searchParams.set('code_challenge', params.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('prompt', 'select_account');
    return url.toString();
  }

  async exchangeCodeAndVerifyIdToken(params: {
    code: string;
    codeVerifier: string;
  }): Promise<VerifiedGoogleIdentity> {
    const body = new URLSearchParams({
      code: params.code,
      client_id: this.clientId,
      client_secret: this.clientSecret,
      redirect_uri: this.redirectUri,
      grant_type: 'authorization_code',
      code_verifier: params.codeVerifier,
    });

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(10_000),
    });

    if (!tokenRes.ok) {
      throw new UnauthorizedError('Failed to exchange Google authorization code');
    }

    const tokenJson = (await tokenRes.json()) as { id_token?: string };
    if (!tokenJson.id_token) {
      throw new UnauthorizedError('Google token response missing id_token');
    }

    try {
      const { payload } = await jwtVerify(tokenJson.id_token, GOOGLE_JWKS, {
        issuer: ['https://accounts.google.com', 'accounts.google.com'],
        audience: this.clientId,
      });

      return {
        subject: typeof payload.sub === 'string' ? payload.sub : '',
        email: typeof payload['email'] === 'string' ? payload['email'] : '',
        emailVerified: payload['email_verified'] === true,
        name: typeof payload['name'] === 'string' ? payload['name'] : 'Google User',
        nonce: typeof payload['nonce'] === 'string' ? payload['nonce'] : undefined,
      };
    } catch {
      throw new UnauthorizedError('Invalid or expired Google ID token');
    }
  }
}

/**
 * Isolated test adapter for automated unit/integration/E2E tests.
 * Never used when GOOGLE_OAUTH_PROVIDER=google.
 */
export class TestGoogleOAuthProvider implements GoogleOAuthProvider {
  public readonly name = 'test' as const;
  private readonly codeMap = new Map<string, VerifiedGoogleIdentity>();

  buildAuthorizationUrl(params: { state: string; nonce: string; codeChallenge: string }): string {
    const url = new URL('http://localhost:3100/api/auth/google/callback');
    url.searchParams.set('state', params.state);
    url.searchParams.set('code', `test_code_${params.nonce}`);
    return url.toString();
  }

  public registerTestCode(code: string, identity: VerifiedGoogleIdentity): void {
    this.codeMap.set(code, identity);
  }

  async exchangeCodeAndVerifyIdToken(params: { code: string }): Promise<VerifiedGoogleIdentity> {
    const identity = this.codeMap.get(params.code);
    if (!identity) {
      throw new UnauthorizedError('Invalid test authorization code');
    }
    this.codeMap.delete(params.code); // Single-use code replay prevention
    return identity;
  }

  public clear(): void {
    this.codeMap.clear();
  }
}

export const testGoogleOAuthProvider = new TestGoogleOAuthProvider();

export function getGoogleOAuthProvider(): GoogleOAuthProvider {
  const env = getEnv();
  if (env.GOOGLE_OAUTH_PROVIDER === 'test') {
    return testGoogleOAuthProvider;
  }

  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REDIRECT_URI) {
    throw new AppError('INTERNAL_ERROR', 'Google OAuth is not configured on the server', 500);
  }

  return new LiveGoogleOAuthProvider(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    env.GOOGLE_REDIRECT_URI
  );
}
