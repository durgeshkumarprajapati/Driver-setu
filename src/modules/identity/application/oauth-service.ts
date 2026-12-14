import { DEFAULT_LOCALE, isSupportedLocale, type AppLocale } from '@/config/locales';
import { normalizeEmail } from '@/modules/identity/domain/identifiers';
import { assertValidGoogleIdentityClaims, generatePkcePair } from '@/modules/identity/domain/oauth';
import { generateOpaqueToken, hashToken } from '@/modules/identity/domain/tokens';
import { recordAuthAuditEvent } from '@/modules/identity/infrastructure/audit/audit-logger';
import { getGoogleOAuthProvider } from '@/modules/identity/infrastructure/oauth/google-oauth-provider';
import { createSessionForUser } from '@/modules/identity/application/session-service';
import type { RequestMeta } from '@/modules/identity/application/auth-service';
import { prisma, withSerializableRetry } from '@/shared/database/prisma';
import { ConflictError, ForbiddenError, UnauthorizedError } from '@/shared/errors';

export const OAUTH_BINDING_COOKIE_NAME = 'ds_oauth_bind';

export async function initiateGoogleOAuthFlow(params: {
  purpose: 'SIGN_IN' | 'LINK';
  userId?: string;
  locale: string;
}): Promise<{ authorizationUrl: string; browserBindingToken: string; expiresAt: Date }> {
  const safeLocale: AppLocale = isSupportedLocale(params.locale) ? params.locale : DEFAULT_LOCALE;
  if (params.purpose === 'LINK' && !params.userId) {
    throw new UnauthorizedError('Authentication required to link Google account');
  }

  const provider = getGoogleOAuthProvider();
  const state = generateOpaqueToken();
  const nonce = generateOpaqueToken();
  const browserBindingToken = generateOpaqueToken();
  const pkce = generatePkcePair();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

  await prisma.oAuthStateChallenge.create({
    data: {
      stateHash: hashToken(state),
      nonceHash: hashToken(nonce),
      codeVerifier: pkce.codeVerifier,
      purpose: params.purpose,
      userId: params.userId ?? null,
      browserBindingHash: hashToken(browserBindingToken),
      locale: safeLocale,
      portal: 'CUSTOMER',
      expiresAt,
    },
  });

  const authorizationUrl = provider.buildAuthorizationUrl({
    state,
    nonce,
    codeChallenge: pkce.codeChallenge,
  });

  return { authorizationUrl, browserBindingToken, expiresAt };
}

export async function handleGoogleOAuthCallback(params: {
  code: string;
  state: string;
  browserBindingToken: string | undefined;
  meta?: RequestMeta;
}): Promise<{
  purpose: 'SIGN_IN' | 'LINK';
  locale: AppLocale;
  redirectPath: string;
  session?: { rawToken: string; sessionId: string; expiresAt: Date };
}> {
  if (!params.browserBindingToken || !params.state || !params.code) {
    throw new UnauthorizedError('Missing OAuth callback parameters');
  }

  const stateHash = hashToken(params.state);
  const bindingHash = hashToken(params.browserBindingToken);
  const now = new Date();

  // Atomically consume OAuth state challenge to prevent replay & CSRF
  const challenge = await withSerializableRetry(() =>
    prisma.$transaction(async (tx) => {
      const found = await tx.oAuthStateChallenge.findUnique({ where: { stateHash } });
      if (
        !found ||
        found.consumedAt !== null ||
        found.expiresAt <= now ||
        found.browserBindingHash !== bindingHash
      ) {
        return null;
      }

      await tx.oAuthStateChallenge.update({
        where: { id: found.id },
        data: { consumedAt: now },
      });

      return found;
    })
  );

  if (!challenge) {
    await recordAuthAuditEvent({
      eventType: 'OAUTH_LOGIN_FAILED',
      outcome: 'BLOCKED',
      correlationId: params.meta?.correlationId,
      ipAddress: params.meta?.ipAddress,
      userAgent: params.meta?.userAgent,
      metadata: { reason: 'invalid_or_replayed_state' },
    });
    throw new UnauthorizedError('Invalid or expired OAuth state');
  }

  const locale: AppLocale = isSupportedLocale(challenge.locale) ? challenge.locale : DEFAULT_LOCALE;

  const provider = getGoogleOAuthProvider();
  const identity = await provider.exchangeCodeAndVerifyIdToken({
    code: params.code,
    codeVerifier: challenge.codeVerifier,
  });

  assertValidGoogleIdentityClaims(identity, challenge.nonceHash);
  const normalizedEmail = normalizeEmail(identity.email);

  // Flow 1: Authenticated Account Linking
  if (challenge.purpose === 'LINK') {
    if (!challenge.userId) {
      throw new UnauthorizedError('Missing authenticated user for account linking');
    }

    await withSerializableRetry(() =>
      prisma.$transaction(async (tx) => {
        const existingSubject = await tx.userOAuthAccount.findUnique({
          where: {
            provider_providerSubject: {
              provider: 'GOOGLE',
              providerSubject: identity.subject,
            },
          },
        });
        if (existingSubject && existingSubject.userId !== challenge.userId) {
          throw new ConflictError(
            'This Google account is already linked to another DriverSetu account'
          );
        }
        if (existingSubject && existingSubject.userId === challenge.userId) {
          return;
        }

        const existingUserLink = await tx.userOAuthAccount.findUnique({
          where: {
            userId_provider: {
              userId: challenge.userId!,
              provider: 'GOOGLE',
            },
          },
        });
        if (existingUserLink) {
          throw new ConflictError('A Google account is already linked to your profile');
        }

        await tx.userOAuthAccount.create({
          data: {
            userId: challenge.userId!,
            provider: 'GOOGLE',
            providerSubject: identity.subject,
            providerEmail: normalizedEmail,
            providerEmailVerified: identity.emailVerified,
          },
        });
      })
    );

    await recordAuthAuditEvent({
      actorUserId: challenge.userId,
      targetUserId: challenge.userId,
      eventType: 'OAUTH_ACCOUNT_LINKED',
      outcome: 'SUCCESS',
      correlationId: params.meta?.correlationId,
      ipAddress: params.meta?.ipAddress,
      userAgent: params.meta?.userAgent,
      metadata: { provider: 'GOOGLE' },
    });

    return { purpose: 'LINK', locale, redirectPath: '/customer' };
  }

  // Flow 2: Google Sign-In / Customer Registration
  const existingLink = await prisma.userOAuthAccount.findUnique({
    where: {
      provider_providerSubject: {
        provider: 'GOOGLE',
        providerSubject: identity.subject,
      },
    },
    include: {
      user: {
        include: { roleAssignments: { select: { role: true } } },
      },
    },
  });

  let userId: string;

  if (existingLink) {
    if (existingLink.user.status === 'SUSPENDED' || existingLink.user.status === 'DISABLED') {
      throw new ForbiddenError('Account is not active');
    }
    const roles = existingLink.user.roleAssignments.map((r) => r.role);
    if (roles.includes('ADMIN') || !roles.includes('CUSTOMER')) {
      throw new ForbiddenError('Google sign-in is only supported for customer accounts');
    }

    userId = existingLink.userId;
    await prisma.user.update({
      where: { id: userId },
      data: { lastLoginAt: now },
    });
  } else {
    // SECURITY: Never auto-link by email alone (prevents pre-hijacking / account takeover)
    const existingByEmail = await prisma.user.findUnique({
      where: { normalizedEmail },
      select: { id: true },
    });

    if (existingByEmail) {
      await recordAuthAuditEvent({
        actorUserId: existingByEmail.id,
        targetUserId: existingByEmail.id,
        eventType: 'OAUTH_LOGIN_FAILED',
        outcome: 'BLOCKED',
        correlationId: params.meta?.correlationId,
        ipAddress: params.meta?.ipAddress,
        userAgent: params.meta?.userAgent,
        metadata: { reason: 'email_exists_requires_authenticated_link' },
      });
      throw new ConflictError(
        'An account with this email already exists. Please sign in and link Google from your profile.'
      );
    }

    const createdUser = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          fullName: identity.name.trim() || 'DriverSetu Customer',
          email: identity.email.trim(),
          normalizedEmail,
          status: 'ACTIVE',
          emailVerifiedAt: now,
          preferredLocale: locale,
          lastLoginAt: now,
          roleAssignments: { create: { role: 'CUSTOMER' } },
          customerProfile: { create: {} },
          oauthAccounts: {
            create: {
              provider: 'GOOGLE',
              providerSubject: identity.subject,
              providerEmail: normalizedEmail,
              providerEmailVerified: identity.emailVerified,
            },
          },
        },
        select: { id: true },
      });
      return user;
    });

    userId = createdUser.id;

    await recordAuthAuditEvent({
      actorUserId: userId,
      targetUserId: userId,
      eventType: 'USER_REGISTERED',
      outcome: 'SUCCESS',
      correlationId: params.meta?.correlationId,
      ipAddress: params.meta?.ipAddress,
      userAgent: params.meta?.userAgent,
      metadata: { role: 'CUSTOMER', provider: 'GOOGLE' },
    });
  }

  const session = await createSessionForUser({
    userId,
    ipAddress: params.meta?.ipAddress,
    userAgent: params.meta?.userAgent,
  });

  await recordAuthAuditEvent({
    actorUserId: userId,
    targetUserId: userId,
    eventType: 'LOGIN_SUCCEEDED',
    outcome: 'SUCCESS',
    correlationId: params.meta?.correlationId,
    ipAddress: params.meta?.ipAddress,
    userAgent: params.meta?.userAgent,
    metadata: { method: 'oauth_google' },
  });

  return {
    purpose: 'SIGN_IN',
    locale,
    redirectPath: '/customer',
    session,
  };
}

export async function getLinkedGoogleAccount(userId: string): Promise<{
  linked: boolean;
  providerEmail: string | null;
}> {
  const link = await prisma.userOAuthAccount.findUnique({
    where: { userId_provider: { userId, provider: 'GOOGLE' } },
    select: { providerEmail: true },
  });
  return {
    linked: Boolean(link),
    providerEmail: link?.providerEmail ?? null,
  };
}

export async function unlinkGoogleAccount(userId: string, meta?: RequestMeta): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { passwordHash: true, mobileVerifiedAt: true },
  });

  if (!user || (!user.passwordHash && !user.mobileVerifiedAt)) {
    throw new ConflictError(
      'Cannot unlink Google without a password or verified mobile number on your account'
    );
  }

  const deleted = await prisma.userOAuthAccount.deleteMany({
    where: { userId, provider: 'GOOGLE' },
  });
  if (deleted.count > 0) {
    await recordAuthAuditEvent({
      actorUserId: userId,
      targetUserId: userId,
      eventType: 'OAUTH_ACCOUNT_UNLINKED',
      outcome: 'SUCCESS',
      correlationId: meta?.correlationId,
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
      metadata: { provider: 'GOOGLE' },
    });
  }
}
