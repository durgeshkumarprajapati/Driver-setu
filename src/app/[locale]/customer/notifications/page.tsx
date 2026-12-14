import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { getCurrentSession, getPortalHomePath } from '@/modules/identity';
import { CustomerShell } from '@/modules/customer/presentation/components/customer-shell';
import { listUserNotifications } from '@/modules/notifications';
import { NotificationsCenterPanel } from '@/modules/notifications/presentation/notifications-center-panel';
import { PushNotificationToggle } from '@/modules/notifications/presentation/push-notification-toggle';
import { SiteHeader } from '@/components/layouts/site-header';
import { ErrorState } from '@/components/common/error-state';

export const dynamic = 'force-dynamic';

export default async function CustomerNotificationsPage({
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

  const t = await getTranslations('notifications');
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

  const data = await listUserNotifications(session!.userId, { limit: 20 });

  return (
    <CustomerShell
      active="notifications"
      fullName={session!.fullName}
      contactLabel={session!.mobileNumber ?? session!.email ?? ''}
      userId={session!.userId}
    >
      <main className="mx-auto w-full max-w-6xl px-4 py-6 lg:px-8 space-y-6">
        <div>
          <h1 className="font-heading text-2xl font-bold text-primary">{t('pageTitle')}</h1>
          <p className="text-sm text-muted-foreground">{t('pageSubtitle')}</p>
        </div>

        <PushNotificationToggle />

        <NotificationsCenterPanel
          initialNotifications={data.notifications}
          initialUnreadCount={data.unreadCount}
          initialNextCursor={data.nextCursor}
          preferencesHref="/customer/preferences"
        />
      </main>
    </CustomerShell>
  );
}
