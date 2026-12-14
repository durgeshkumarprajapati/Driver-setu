import { cookies } from 'next/headers';
import {
  assertAuthenticated,
  assertPermission,
  assertRole,
  assertSelfOrPermission,
  type Permission,
  type UserRole,
} from '@/shared/auth';
import { prisma } from '@/shared/database/prisma';
import { ForbiddenError } from '@/shared/errors';
import {
  SESSION_COOKIE_NAME,
  validateSessionToken,
  type ValidatedSessionContext,
} from './session-service';

export async function getCurrentSession(): Promise<ValidatedSessionContext | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return validateSessionToken(rawToken);
}

export async function requireAuthenticatedUser(): Promise<ValidatedSessionContext> {
  const ctx = await getCurrentSession();
  assertAuthenticated(ctx?.authSession);
  return ctx!;
}

export async function requireRole(
  required: UserRole | readonly UserRole[]
): Promise<ValidatedSessionContext> {
  const ctx = await requireAuthenticatedUser();
  assertRole(ctx.authSession, required);
  return ctx;
}

export async function requirePermission(permission: Permission): Promise<ValidatedSessionContext> {
  const ctx = await requireAuthenticatedUser();
  if (permission === 'admin:operations:reconciliation:read') {
    assertRole(ctx.authSession, 'ADMIN');
    const adminProfile = await prisma.adminProfile.findUnique({
      where: { userId: ctx.userId },
      select: { isSuperAdmin: true },
    });
    if (!adminProfile?.isSuperAdmin) {
      throw new ForbiddenError(
        'Reconciliation access requires admin:operations:reconciliation:read.'
      );
    }
    return ctx;
  }
  assertPermission(ctx.authSession, permission);
  return ctx;
}

export async function requireAdmin(): Promise<ValidatedSessionContext> {
  return requirePermission('admin:access');
}

export async function requireSelfOrPermission(
  targetUserId: string,
  permission: Permission
): Promise<ValidatedSessionContext> {
  const ctx = await requireAuthenticatedUser();
  assertSelfOrPermission(ctx.authSession, targetUserId, permission);
  return ctx;
}
