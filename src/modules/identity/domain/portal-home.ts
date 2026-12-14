import type { UserRole } from '@/generated/prisma/client';

export type PortalHomePath = '/admin' | '/driver' | '/customer';

/**
 * Dashboard a signed-in user lands on. Priority when an account holds several roles:
 * ADMIN, then DRIVER, then CUSTOMER. Returns null when the account has none of them.
 */
export function getPortalHomePath(roles: readonly UserRole[]): PortalHomePath | null {
  if (roles.includes('ADMIN')) return '/admin';
  if (roles.includes('DRIVER')) return '/driver';
  if (roles.includes('CUSTOMER')) return '/customer';
  return null;
}
