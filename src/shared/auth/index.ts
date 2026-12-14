import { ForbiddenError, UnauthorizedError } from '@/shared/errors';

export type UserRole = 'CUSTOMER' | 'DRIVER' | 'ADMIN';

export type Permission =
  | 'identity:read:self'
  | 'identity:update:self'
  | 'identity:manage'
  | 'customer:read:self'
  | 'customer:update:self'
  | 'driver:read:self'
  | 'driver:update:self'
  | 'driver:availability:manage'
  | 'booking:create'
  | 'booking:read_own'
  | 'booking:cancel_own'
  | 'booking:respond_assigned'
  | 'trip:read_own'
  | 'trip:update_status'
  | 'trip:otp:request'
  | 'trip:otp:verify'
  | 'payment:create'
  | 'payment:read_own'
  | 'payment:refund'
  | 'vehicle:manage_own'
  | 'kyc:upload_own'
  | 'kyc:review_all'
  | 'pricing:configure'
  | 'notification:read_own'
  | 'dispute:create_own'
  | 'dispute:read_own'
  | 'dispute:manage_all'
  | 'review:create_own'
  | 'review:moderate_all'
  | 'offer:manage_all'
  | 'audit:read_all'
  | 'admin:access'
  | 'admin:manage_users'
  | 'admin:manage_roles'
  | 'admin:operations:reconciliation:read'
  | 'support:create_own'
  | 'support:read_own'
  | 'support:manage'
  | 'booking:reschedule_own'
  | 'notification:manage_own'
  | 'analytics:read'
  | 'settlement:manage'
  | 'chat:use'
  | 'tracking:share_own'
  | 'tracking:view_own'
  | 'noshow:report_own'
  | 'payout_account:manage_own'
  | 'policy:manage';

const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  CUSTOMER: [
    'identity:read:self',
    'identity:update:self',
    'customer:read:self',
    'customer:update:self',
    'booking:create',
    'booking:read_own',
    'booking:cancel_own',
    'trip:read_own',
    'trip:otp:request',
    'payment:create',
    'payment:read_own',
    'vehicle:manage_own',
    'notification:read_own',
    'dispute:create_own',
    'dispute:read_own',
    'review:create_own',
    'support:create_own',
    'support:read_own',
    'booking:reschedule_own',
    'notification:manage_own',
    'chat:use',
    'tracking:view_own',
    'noshow:report_own',
  ],
  DRIVER: [
    'identity:read:self',
    'identity:update:self',
    'driver:read:self',
    'driver:update:self',
    'driver:availability:manage',
    'booking:read_own',
    'booking:respond_assigned',
    'trip:read_own',
    'trip:update_status',
    'trip:otp:verify',
    'kyc:upload_own',
    'notification:read_own',
    'dispute:create_own',
    'dispute:read_own',
    'support:create_own',
    'support:read_own',
    'notification:manage_own',
    'chat:use',
    'tracking:share_own',
    'noshow:report_own',
    'payout_account:manage_own',
  ],
  ADMIN: [
    'identity:read:self',
    'identity:update:self',
    'identity:manage',
    'admin:access',
    'admin:manage_users',
    'admin:manage_roles',
    'payment:refund',
    'kyc:review_all',
    'pricing:configure',
    'notification:read_own',
    'dispute:manage_all',
    'review:moderate_all',
    'offer:manage_all',
    'audit:read_all',
    'support:manage',
    'analytics:read',
    'settlement:manage',
    'notification:manage_own',
    'policy:manage',
  ],
};

export interface AuthSession {
  sessionId?: string;
  userId: string;
  roles: readonly UserRole[];
  /** Primary/active role convenience for single-role callers. */
  role: UserRole;
}

export function getPermissionsForRoles(roles: readonly UserRole[]): Set<Permission> {
  const perms = new Set<Permission>();
  for (const role of roles) {
    for (const perm of ROLE_PERMISSIONS[role]) {
      perms.add(perm);
    }
  }
  return perms;
}

export function hasPermission(
  roleOrRoles: UserRole | readonly UserRole[],
  permission: Permission
): boolean {
  const roles = (Array.isArray(roleOrRoles) ? roleOrRoles : [roleOrRoles]) as readonly UserRole[];
  return roles.some((role) => ROLE_PERMISSIONS[role].includes(permission));
}

export function hasRole(
  session: AuthSession | null | undefined,
  required: UserRole | readonly UserRole[]
): boolean {
  if (!session) return false;
  const list = Array.isArray(required) ? required : [required];
  return list.some((r) => session.roles.includes(r));
}

export function assertAuthenticated(session: AuthSession | null | undefined): AuthSession {
  if (!session) {
    throw new UnauthorizedError();
  }
  return session;
}

export function assertRole(
  session: AuthSession | null | undefined,
  required: UserRole | readonly UserRole[]
): AuthSession {
  const activeSession = assertAuthenticated(session);
  if (!hasRole(activeSession, required)) {
    throw new ForbiddenError();
  }
  return activeSession;
}

export function assertPermission(
  session: AuthSession | null | undefined,
  permission: Permission
): AuthSession {
  const activeSession = assertAuthenticated(session);
  if (!hasPermission(activeSession.roles, permission)) {
    throw new ForbiddenError();
  }
  return activeSession;
}

export function assertSelfOrPermission(
  session: AuthSession | null | undefined,
  targetUserId: string,
  permission: Permission
): AuthSession {
  const activeSession = assertAuthenticated(session);
  if (activeSession.userId === targetUserId) {
    return activeSession;
  }
  if (!hasPermission(activeSession.roles, permission)) {
    throw new ForbiddenError();
  }
  return activeSession;
}
