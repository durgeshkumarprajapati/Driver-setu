import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/common/empty-state';
import type {
  DriverTripReportFilters,
  DriverTripReportPage,
  DriverTripRowStatus,
} from '@/modules/trip/domain/driver-trip-report';
import { driverTripsHref } from '@/modules/trip/presentation/driver-trip-filters';
import { formatInrFromPaise } from '@/shared/utils/format';

function SummaryCard({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface-white p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-heading text-lg font-bold text-primary tabular-nums" data-testid={testId}>
        {value}
      </p>
    </div>
  );
}

export function DriverTripReportTable({
  report,
  filters,
}: {
  report: DriverTripReportPage;
  filters: DriverTripReportFilters;
}) {
  const t = useTranslations('tripReports');
  const format = useFormatter();
  const { summary } = report;

  const dateTime = (iso: string) =>
    format.dateTime(new Date(iso), {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Kolkata',
    });

  function statusBadge(s: DriverTripRowStatus) {
    switch (s) {
      case 'COMPLETED':
        return <Badge variant="success">{t('statusCompleted')}</Badge>;
      case 'CANCELLED':
        return <Badge variant="outline">{t('statusCancelled')}</Badge>;
      case 'IN_PROGRESS':
        return <Badge variant="gold">{t('statusInProgress')}</Badge>;
      default:
        return <Badge variant="gold">{t('statusUpcoming')}</Badge>;
    }
  }

  const methodLabel = (m: 'ONLINE' | 'CASH' | null) =>
    m === 'CASH' ? t('paymentCash') : m === 'ONLINE' ? t('paymentOnline') : t('notAvailable');

  const first = report.total === 0 ? 0 : (report.page - 1) * report.pageSize + 1;
  const last = Math.min(report.total, report.page * report.pageSize);

  return (
    <div className="space-y-4">
      <div
        className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6"
        data-testid="driver-trip-summary"
      >
        <SummaryCard label={t('sumTrips')} value={String(summary.trips)} testId="sum-trips" />
        <SummaryCard
          label={t('sumCompleted')}
          value={String(summary.completedTrips)}
          testId="sum-completed"
        />
        <SummaryCard label={t('sumHours')} value={String(summary.totalHours)} testId="sum-hours" />
        <SummaryCard
          label={t('sumGross')}
          value={formatInrFromPaise(summary.grossPaise)}
          testId="sum-gross"
        />
        <SummaryCard
          label={t('sumCommission')}
          value={formatInrFromPaise(summary.commissionPaise)}
          testId="sum-commission"
        />
        <SummaryCard
          label={t('sumNet')}
          value={formatInrFromPaise(summary.netPaise)}
          testId="sum-net"
        />
      </div>

      {report.rows.length === 0 ? (
        <EmptyState title={t('emptyTitle')} description={t('emptyDesc')} />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface-white">
          <table className="w-full border-collapse text-sm" data-testid="driver-trip-table">
            <caption className="sr-only">{t('tableCaption')}</caption>
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th scope="col" className="px-3 py-2 text-start font-semibold">
                  {t('colDate')}
                </th>
                <th scope="col" className="px-3 py-2 text-start font-semibold">
                  {t('colRef')}
                </th>
                <th scope="col" className="px-3 py-2 text-start font-semibold">
                  {t('colStatus')}
                </th>
                <th scope="col" className="px-3 py-2 text-start font-semibold">
                  {t('colPayment')}
                </th>
                <th scope="col" className="px-3 py-2 text-end font-semibold">
                  {t('colGross')}
                </th>
                <th scope="col" className="px-3 py-2 text-end font-semibold">
                  {t('colNet')}
                </th>
              </tr>
            </thead>
            <tbody>
              {report.rows.map((r) => (
                <tr
                  key={r.bookingId}
                  className="border-b border-border last:border-0"
                  data-testid={`driver-trip-row-${r.bookingRef}`}
                >
                  <td className="px-3 py-2 whitespace-nowrap">{dateTime(r.scheduledStartAt)}</td>
                  <td className="px-3 py-2 font-mono text-xs">
                    {r.tripId ? (
                      <Link
                        href={`/driver/trips/${r.tripId}`}
                        className="font-semibold text-primary underline-offset-2 hover:underline"
                      >
                        {r.bookingRef}
                      </Link>
                    ) : (
                      r.bookingRef
                    )}
                    <span className="block font-sans text-muted-foreground">
                      {r.pickupCity} · {t('hoursShort', { count: r.durationHours })}
                    </span>
                  </td>
                  <td className="px-3 py-2">{statusBadge(r.status)}</td>
                  <td className="px-3 py-2">{methodLabel(r.paymentMethod)}</td>
                  <td className="px-3 py-2 text-end tabular-nums">
                    {formatInrFromPaise(r.grossPaise)}
                  </td>
                  <td className="px-3 py-2 text-end tabular-nums">
                    {formatInrFromPaise(r.netPaise)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <nav
        aria-label={t('paginationAria')}
        className="flex flex-wrap items-center justify-between gap-3"
      >
        <p className="text-xs text-muted-foreground tabular-nums" data-testid="driver-trip-total">
          {t('showing', { first, last, total: report.total })}
        </p>
        {report.totalPages > 1 ? (
          <div className="flex items-center gap-2">
            {report.page > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={driverTripsHref(filters, report.page - 1)} rel="prev">
                  {t('previous')}
                </Link>
              </Button>
            ) : null}
            <span className="text-xs tabular-nums text-muted-foreground">
              {t('pageOf', { page: report.page, totalPages: report.totalPages })}
            </span>
            {report.page < report.totalPages ? (
              <Button asChild variant="outline" size="sm">
                <Link href={driverTripsHref(filters, report.page + 1)} rel="next">
                  {t('next')}
                </Link>
              </Button>
            ) : null}
          </div>
        ) : null}
      </nav>
    </div>
  );
}
