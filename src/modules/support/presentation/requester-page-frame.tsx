import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@/components/common/error-state';
import { SiteHeader } from '@/components/layouts/site-header';
import { redirect } from '@/i18n/navigation';
import { CustomerShell } from '@/modules/customer/presentation/components/customer-shell';
import { DriverBackHeader } from '@/modules/driver/presentation/driver-page-chrome';
import { DriverShell } from '@/modules/driver/presentation/driver-shell';
import { getCurrentSession, getPortalHomePath } from '@/modules/identity';
import type { ValidatedSessionContext } from '@/modules/identity/application/session-service';

export type RequesterPortal = 'CUSTOMER' | 'DRIVER';

export const SUPPORT_BASE_PATH: Record<RequesterPortal, string> = {
  CUSTOMER: '/customer/support',
  DRIVER: '/driver/support',
};

/** Resolves the signed-in session for a requester portal; redirects when signed out. */
export async function getRequesterSession(
  locale: string,
  portal: RequesterPortal
): Promise<ValidatedSessionContext | null> {
  const session = await getCurrentSession();
  if (!session) {
    redirect({ href: portal === 'DRIVER' ? '/driver/login' : '/login', locale });
  }
  return session!.roles.includes(portal) ? session : null;
}

export async function RequesterUnauthorized() {
  const tPortal = await getTranslations('portal');
  const session = await getCurrentSession();
  return (
    <div className="min-h-screen flex flex-col">
      <SiteHeader portalHref={session ? getPortalHomePath(session.roles) : undefined} />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12">
        <ErrorState
          title={tPortal('unauthorizedTitle')}
          description={tPortal('unauthorizedDesc')}
        />
      </main>
    </div>
  );
}

/** Role-aware shell: CustomerShell active="support" or DriverShell active="support". */
export async function RequesterPageFrame({
  portal,
  session,
  children,
}: {
  portal: RequesterPortal;
  session: ValidatedSessionContext;
  children: ReactNode;
}) {
  if (portal === 'DRIVER') {
    const t = await getTranslations('supportDesk');
    return (
      <DriverShell active="support" header={<DriverBackHeader title={t('navTitle')} />}>
        {children}
      </DriverShell>
    );
  }
  return (
    <CustomerShell
      active="support"
      fullName={session.fullName}
      contactLabel={session.mobileNumber ?? session.email ?? ''}
      userId={session.userId}
    >
      <main className="w-full px-4 py-6 lg:px-8">{children}</main>
    </CustomerShell>
  );
}
