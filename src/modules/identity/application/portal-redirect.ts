import { redirect } from '@/i18n/navigation';
import { getPortalHomePath } from '../domain/portal-home';
import { getCurrentSession } from './guards';

/**
 * For public entry pages (landing, login screens): if the visitor already has a VALID session,
 * send them straight to their dashboard until they sign out. The session is validated server-side
 * (expired/revoked/suspended sessions return null), so this cannot loop with the portal pages'
 * "no session -> login" redirects. Call from a Server Component; `redirect` throws, so nothing
 * after it runs.
 */
export async function redirectAuthenticatedToDashboard(locale: string): Promise<void> {
  const session = await getCurrentSession();
  if (!session) return;
  const href = getPortalHomePath(session.roles);
  if (href) redirect({ href, locale });
}
