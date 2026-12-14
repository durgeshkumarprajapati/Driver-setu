import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { getCurrentSession } from '@/modules/identity';
import { getDriverEarningsSummary, getDriverPeriodEarnings } from '@/modules/driver';
import { DriverEarningsPanel } from '@/modules/driver/presentation/driver-earnings-panel';
import {
  DriverBackHeader,
  DriverSectionTabs,
  PartnerChip,
} from '@/modules/driver/presentation/driver-page-chrome';
import { DriverShell } from '@/modules/driver/presentation/driver-shell';
import { SiteHeader } from '@/components/layouts/site-header';
import { ErrorState } from '@/components/common/error-state';

export const dynamic = 'force-dynamic';

export default async function DriverEarningsPage({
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

  const [tPortal, tDash] = await Promise.all([
    getTranslations('portal'),
    getTranslations('driverDash'),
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

  const [summary, period] = await Promise.all([
    getDriverEarningsSummary(session!.userId),
    getDriverPeriodEarnings(session!.userId).catch(() => null),
  ]);

  return (
    <DriverShell
      active="earnings"
      header={
        <DriverBackHeader
          title={tDash('earningsKycTitle')}
          trailing={<PartnerChip profileId={summary.driverProfileId} />}
        />
      }
    >
      <DriverSectionTabs active="earnings" />
      <DriverEarningsPanel summary={summary} period={period} />
    </DriverShell>
  );
}
