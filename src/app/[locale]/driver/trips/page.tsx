import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { getCurrentSession } from '@/modules/identity';
import { DriverBackHeader } from '@/modules/driver/presentation/driver-page-chrome';
import { DriverShell } from '@/modules/driver/presentation/driver-shell';
import { DRIVER_TRIP_REPORT_PAGE_SIZE } from '@/modules/trip/domain/driver-trip-report';
import { getDriverTripReportRepo } from '@/modules/trip/infrastructure/driver-trip-report-repository';
import { DriverTripFilterBar } from '@/modules/trip/presentation/driver-trip-filters';
import { DriverTripReportTable } from '@/modules/trip/presentation/driver-trip-report-table';
import {
  driverTripReportQuerySchema,
  pickDriverTripParams,
} from '@/modules/trip/validation/driver-trip-report-schema';
import { SiteHeader } from '@/components/layouts/site-header';
import { ErrorState } from '@/components/common/error-state';

export const dynamic = 'force-dynamic';

export default async function DriverTripsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  const rawSearch = await searchParams;
  setRequestLocale(locale);

  const session = await getCurrentSession();
  if (!session) {
    redirect({ href: '/driver/login', locale });
  }

  const [tPortal, tRep] = await Promise.all([
    getTranslations('portal'),
    getTranslations('tripReports'),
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

  const parsed = driverTripReportQuerySchema.safeParse(
    pickDriverTripParams(rawSearch, ['from', 'to', 'status', 'payment', 'q', 'page'])
  );
  const query = parsed.success
    ? parsed.data
    : driverTripReportQuerySchema.parse({ pageSize: DRIVER_TRIP_REPORT_PAGE_SIZE });
  const { page, pageSize, ...filters } = query;
  const report = await getDriverTripReportRepo(session!.userId, filters, { page, pageSize });

  return (
    <DriverShell active="trips" header={<DriverBackHeader title={tRep('pageTitle')} />}>
      <div>
        <h1 className="font-heading text-2xl font-bold text-primary text-balance">
          {tRep('pageTitle')}
        </h1>
        <p className="text-sm text-muted-foreground text-pretty">{tRep('pageSubtitle')}</p>
      </div>
      <DriverTripFilterBar
        filters={filters}
        errorMessage={parsed.success ? null : tRep('invalidFilters')}
      />
      <DriverTripReportTable report={report} filters={filters} />
    </DriverShell>
  );
}
