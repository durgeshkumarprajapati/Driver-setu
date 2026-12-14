import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { getCurrentSession } from '@/modules/identity';
import {
  getDriverCalendar,
  resolveWeekStart,
  weekRange,
} from '@/modules/driver/application/driver-calendar-service';
import { DriverCalendarView } from '@/modules/driver/presentation/driver-calendar-view';
import { DriverBackHeader } from '@/modules/driver/presentation/driver-page-chrome';
import { DriverShell } from '@/modules/driver/presentation/driver-shell';
import { SiteHeader } from '@/components/layouts/site-header';
import { ErrorState } from '@/components/common/error-state';

export const dynamic = 'force-dynamic';

export default async function DriverCalendarPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ week?: string | string[] }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { week } = await searchParams;

  const session = await getCurrentSession();
  if (!session) {
    redirect({ href: '/driver/login', locale });
  }

  const [tPortal, t] = await Promise.all([
    getTranslations('portal'),
    getTranslations('driverCalendar'),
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

  const weekStart = resolveWeekStart(Array.isArray(week) ? week[0] : week);
  const { from, to } = weekRange(weekStart);
  const calendar = await getDriverCalendar(session!.userId, from, to);

  return (
    <DriverShell active="calendar" wide header={<DriverBackHeader title={t('title')} />}>
      <DriverCalendarView calendar={calendar} weekStart={weekStart} />
    </DriverShell>
  );
}
