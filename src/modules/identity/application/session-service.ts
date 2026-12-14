import { cookies } from 'next/headers';
import type { AccountStatus, UserRole } from '@/generated/prisma/client';
import { generateOpaqueToken, hashToken } from '@/modules/identity/domain/tokens';
import { prisma } from '@/shared/database/prisma';
import { getEnv } from '@/shared/env';
import type { AuthSession } from '@/shared/auth';

export const SESSION_COOKIE_NAME = 'ds_session';

export interface ValidatedSessionContext {
  sessionId: string;
  userId: string;
  fullName: string;
  email: string | null;
  mobileNumber: string | null;
  status: AccountStatus;
  preferredLocale: string;
  roles: UserRole[];
  expiresAt: Date;
  authSession: AuthSession;
}

export function getSessionCookieOptions(expiresAt: Date) {
  const env = getEnv();
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    expires: expiresAt,
  };
}

export async function createSessionForUser(params: {
  userId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}): Promise<{ rawToken: string; sessionId: string; expiresAt: Date }> {
  const env = getEnv();
  const rawToken = generateOpaqueToken();
  const tokenHash = hashToken(rawToken);
  const ttlMs = env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;
  const expiresAt = new Date(Date.now() + ttlMs);

  const session = await prisma.session.create({
    data: {
      userId: params.userId,
      tokenHash,
      expiresAt,
      ipAddress: params.ipAddress ?? null,
      userAgent: params.userAgent?.slice(0, 255) ?? null,
    },
    select: { id: true, expiresAt: true },
  });

  return { rawToken, sessionId: session.id, expiresAt: session.expiresAt };
}

export async function validateSessionToken(
  rawToken: string | undefined | null
): Promise<ValidatedSessionContext | null> {
  if (!rawToken || rawToken.length < 20) {
    return null;
  }

  const tokenHash = hashToken(rawToken);
  const now = new Date();

  const session = await prisma.session.findUnique({
    where: { tokenHash },
    include: {
      user: {
        include: {
          roleAssignments: { select: { role: true } },
        },
      },
    },
  });

  if (!session || session.revokedAt !== null || session.expiresAt <= now) {
    return null;
  }

  if (session.user.status === 'SUSPENDED' || session.user.status === 'DISABLED') {
    return null;
  }

  const roles = session.user.roleAssignments.map((r) => r.role);
  if (roles.length === 0) {
    return null;
  }

  // Sliding renewal if less than 50% of TTL remains
  const env = getEnv();
  const ttlMs = env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;
  const remainingMs = session.expiresAt.getTime() - now.getTime();
  let expiresAt = session.expiresAt;

  if (remainingMs < ttlMs / 2) {
    expiresAt = new Date(now.getTime() + ttlMs);
    await prisma.session.update({
      where: { id: session.id },
      data: { lastSeenAt: now, expiresAt },
    });
  }

  return {
    sessionId: session.id,
    userId: session.user.id,
    fullName: session.user.fullName,
    email: session.user.email,
    mobileNumber: session.user.mobileNumber,
    status: session.user.status,
    preferredLocale: session.user.preferredLocale,
    roles,
    expiresAt,
    authSession: {
      sessionId: session.id,
      userId: session.user.id,
      roles,
      role: roles[0]!,
    },
  };
}

export async function revokeSessionById(sessionId: string): Promise<void> {
  await prisma.session.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeAllUserSessions(userId: string): Promise<number> {
  const result = await prisma.session.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count;
}

export async function setSessionCookieOnServer(rawToken: string, expiresAt: Date): Promise<void> {
  const cookieStore = await cookies();
  const opts = getSessionCookieOptions(expiresAt);
  cookieStore.set(opts.name, rawToken, {
    httpOnly: opts.httpOnly,
    secure: opts.secure,
    sameSite: opts.sameSite,
    path: opts.path,
    expires: opts.expires,
  });
}

export async function clearSessionCookieOnServer(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}
