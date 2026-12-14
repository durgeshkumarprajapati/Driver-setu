import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentSession } from '@/modules/identity';
import { DriverBackHeader } from '@/modules/driver/presentation/driver-page-chrome';
import { DriverShell } from '@/modules/driver/presentation/driver-shell';
import { listUserNotifications } from '@/modules/notifications';
import { NotificationsCenterPanel } from '@/modules/notifications/presentation/notifications-center-panel';
import { PushNotificationToggle } from '@/modules/notifications/presentation/push-notification-toggle';
import { SiteHeader } from '@/components/layouts/site-header';
import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/common/error-state';

export const dynamic = 'force-dynamic';

export default async function DriverNotificationsPage({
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

  const t = await getTranslations('notifications');
  const tKyc = await getTranslations('kyc');
  const tPortal = await getTranslations('portal');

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

  const data = await listUserNotifications(session!.userId, { limit: 20 });

  return (
    <DriverShell
      active="notifications"
      header={
        <DriverBackHeader title={(await getTranslations('driverDash'))('pageNotifications')} />
      }
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-heading text-2xl font-bold text-primary">{t('pageTitle')}</h1>
            <p className="text-sm text-muted-foreground">{t('pageSubtitle')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/driver">{tKyc('backToPortal')}</Link>
            </Button>
          </div>
        </div>

        <PushNotificationToggle />

        <NotificationsCenterPanel
          initialNotifications={data.notifications}
          initialUnreadCount={data.unreadCount}
          initialNextCursor={data.nextCursor}
        />
      </div>
    </DriverShell>
  );
}
