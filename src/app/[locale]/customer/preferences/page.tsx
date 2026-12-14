import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { getCurrentSession, getPortalHomePath } from '@/modules/identity';
import { CustomerShell } from '@/modules/customer/presentation/components/customer-shell';
import { getCustomerPreferences } from '@/modules/customer';
import { getNotificationPreferences } from '@/modules/notifications/application/notification-preference-service';
import { NotificationPreferencesForm } from '@/modules/notifications/presentation/notification-preferences-form';
import { CustomerPreferencesPanel } from '@/modules/customer/presentation/components/customer-preferences-panel';
import { SiteHeader } from '@/components/layouts/site-header';
import { ErrorState } from '@/components/common/error-state';

export const dynamic = 'force-dynamic';

export default async function CustomerPreferencesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const session = await getCurrentSession();
  if (!session) {
    redirect({ href: '/login', locale });
  }

  const tNav = await getTranslations('nav');
  const tPortal = await getTranslations('portal');

  if (!session!.roles.includes('CUSTOMER')) {
    return (
      <div className="min-h-screen flex flex-col">
        <SiteHeader portalHref={getPortalHomePath(session!.roles)} />
        <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12">
          <ErrorState
            title={tPortal('unauthorizedTitle')}
            description={tPortal('unauthorizedDesc')}
          />
        </main>
      </div>
    );
  }

  const [preferences, notificationPreferences] = await Promise.all([
    getCustomerPreferences(session!.userId),
    getNotificationPreferences(session!.userId),
  ]);

  return (
    <CustomerShell
      active="preferences"
      fullName={session!.fullName}
      contactLabel={session!.mobileNumber ?? session!.email ?? ''}
      userId={session!.userId}
    >
      <main className="mx-auto w-full max-w-6xl px-4 py-6 lg:px-8 space-y-6">
        <div>
          <h1 className="font-heading text-2xl font-bold text-primary">{tNav('customerPortal')}</h1>
          <p className="text-sm text-muted-foreground">
            {tPortal('welcomeUser')}:{' '}
            <span className="font-semibold text-foreground">{session!.fullName}</span>
          </p>
        </div>

        <CustomerPreferencesPanel initialPreferences={preferences} />

        <NotificationPreferencesForm initial={notificationPreferences} showBrowserPush />
      </main>
    </CustomerShell>
  );
}
