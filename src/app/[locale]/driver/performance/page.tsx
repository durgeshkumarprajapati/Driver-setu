import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { getCurrentSession } from '@/modules/identity';
import { DriverBackHeader, PartnerChip } from '@/modules/driver/presentation/driver-page-chrome';
import { DriverShell } from '@/modules/driver/presentation/driver-shell';
import { getDriverPerformanceSummary } from '@/modules/driver';
import { DriverPerformancePanel } from '@/modules/driver/presentation/driver-performance-panel';
import { SiteHeader } from '@/components/layouts/site-header';
import { ErrorState } from '@/components/common/error-state';

export const dynamic = 'force-dynamic';

export default async function DriverPerformancePage({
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

  const summary = await getDriverPerformanceSummary(session!.userId);

  return (
    <DriverShell
      active="performance"
      header={
        <DriverBackHeader
          title={(await getTranslations('driverDash'))('pagePerformance')}
          trailing={<PartnerChip profileId={summary.driverProfileId} />}
        />
      }
    >
      <DriverPerformancePanel summary={summary} />
    </DriverShell>
  );
}
