import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentSession } from '@/modules/identity';
import { DriverBackHeader } from '@/modules/driver/presentation/driver-page-chrome';
import { DriverShell } from '@/modules/driver/presentation/driver-shell';
import { getNotificationPreferences } from '@/modules/notifications/application/notification-preference-service';
import { NotificationPreferencesForm } from '@/modules/notifications/presentation/notification-preferences-form';
import { SiteHeader } from '@/components/layouts/site-header';
import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/common/error-state';

export const dynamic = 'force-dynamic';

export default async function DriverNotificationSettingsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const session = await getCurrentSession();
  if (!session) {
    redirect({ href: '/driver/login', locale });
  }

  const [tPortal, tKyc, tPrefs, tFeat] = await Promise.all([
    getTranslations('portal'),
    getTranslations('kyc'),
    getTranslations('notifPrefs'),
    getTranslations('featureNav'),
  ]);

  if (!session!.roles.includes('DRIVER')) {
    return (
      <div className="min-h-screen flex flex-col">
        <SiteHeader />
        <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12">
          <ErrorState
            title={tPortal('unauthorizedTitle')}
            description={tPortal('unauthorizedDesc')}
          />
        </main>
      </div>
    );
  }

  const preferences = await getNotificationPreferences(session!.userId);

  return (
    <DriverShell
      active="notificationSettings"
      header={<DriverBackHeader title={tFeat('navNotificationSettings')} />}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-heading text-2xl font-bold text-primary">{tPrefs('pageTitle')}</h1>
            <p className="text-sm text-muted-foreground">{tPrefs('pageSubtitle')}</p>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/driver">{tKyc('backToPortal')}</Link>
          </Button>
        </div>

        <NotificationPreferencesForm initial={preferences} showBrowserPush />
      </div>
    </DriverShell>
  );
}
