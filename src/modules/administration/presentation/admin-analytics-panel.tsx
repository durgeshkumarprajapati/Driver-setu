import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import type { AnalyticsKpis } from '@/modules/administration/domain/analytics';
import type { AnalyticsReportDto } from '@/modules/administration/infrastructure/analytics-repository';
import { formatInrFromPaise } from '@/shared/utils/format';

const FIELD =
  'flex h-10 w-full rounded-lg border border-input bg-surface-white px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

function pct(rate: number | null): string {
  return rate === null ? '—' : `${Math.round(rate * 1000) / 10}%`;
}

function KpiCard({
  label,
  value,
  delta,
  note,
  testId,
}: {
  label: string;
  value: string;
  delta?: number | null;
  note?: string;
  testId?: string;
}) {
  const t = useTranslations('adminAnalytics');
  return (
    <div
      className="rounded-xl border border-border bg-surface-white p-4 flex flex-col gap-1 min-w-0"
      data-testid={testId}
    >
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="font-heading text-xl font-bold text-primary tabular-nums break-words">
        {value}
      </p>
      {delta !== undefined ? (
        <p className="text-xs text-muted-foreground">
          {delta === null
            ? t('deltaNotAvailable')
            : t('deltaVsPrevious', { value: `${delta > 0 ? '+' : ''}${delta}%` })}
        </p>
      ) : null}
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
    </div>
  );
}

function DailyChart({ daily }: { daily: AnalyticsReportDto['daily'] }) {
  const t = useTranslations('adminAnalytics');
  const max = Math.max(1, ...daily.map((d) => d.gmvPaise));
  const peak = daily.reduce((best, d) => (d.gmvPaise > best.gmvPaise ? d : best), daily[0]!);
  const total = daily.reduce((acc, d) => acc + d.gmvPaise, 0);
  const W = 600;
  const H = 160;
  const gap = daily.length > 120 ? 0 : 1;
  const barW = W / daily.length;
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="text-sm font-medium text-foreground">{t('chartTitle')}</figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={t('chartAlt', {
          days: daily.length,
          total: formatInrFromPaise(total),
          peakDate: peak.date,
          peak: formatInrFromPaise(peak.gmvPaise),
        })}
        className="w-full h-40 rounded-lg border border-border bg-background"
        preserveAspectRatio="none"
      >
        {daily.map((d, i) => {
          const h = Math.round((d.gmvPaise / max) * (H - 4));
          return (
            <rect
              key={d.date}
              x={i * barW}
              y={H - h}
              width={Math.max(1, barW - gap)}
              height={h}
              className="fill-primary"
            >
              <title>{`${d.date}: ${formatInrFromPaise(d.gmvPaise)}`}</title>
            </rect>
          );
        })}
      </svg>
      <p className="text-xs text-muted-foreground">
        {t('chartSummary', {
          total: formatInrFromPaise(total),
          peakDate: peak.date,
          peak: formatInrFromPaise(peak.gmvPaise),
        })}
      </p>
    </figure>
  );
}

export function AdminAnalyticsPanel({
  report,
  error,
  exportHref,
}: {
  report: AnalyticsReportDto;
  error?: string | null;
  exportHref: string;
}) {
  const t = useTranslations('adminAnalytics');
  const k: AnalyticsKpis = report.kpis;
  const d = report.deltas;
  const presets = ['7d', '30d', '90d', 'this_month', 'last_month', 'custom'] as const;
  const card = 'rounded-xl border border-border bg-surface-white p-4 flex flex-col gap-3 min-w-0';
  const th = 'px-2 py-2 text-start text-xs font-semibold text-muted-foreground whitespace-nowrap';
  const td = 'px-2 py-2 text-sm tabular-nums whitespace-nowrap';

  return (
    <div className="flex flex-col gap-6">
      <form method="get" className={card} aria-label={t('filtersLabel')}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <label htmlFor="an-preset" className="text-sm font-medium text-foreground">
              {t('rangeLabel')}
            </label>
            <select
              id="an-preset"
              name="preset"
              defaultValue={report.range.preset}
              className={FIELD}
            >
              {presets.map((p) => (
                <option key={p} value={p}>
                  {t(`preset_${p}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="an-from" className="text-sm font-medium text-foreground">
              {t('fromLabel')}
            </label>
            <input
              id="an-from"
              name="from"
              type="date"
              defaultValue={report.range.from}
              className={FIELD}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="an-to" className="text-sm font-medium text-foreground">
              {t('toLabel')}
            </label>
            <input
              id="an-to"
              name="to"
              type="date"
              defaultValue={report.range.to}
              className={FIELD}
            />
          </div>
          <div className="flex items-end">
            <label className="flex items-center gap-2 text-sm text-foreground min-h-10">
              <input type="hidden" name="includeDemo" value="0" />
              <input
                type="checkbox"
                name="includeDemo"
                value="1"
                defaultChecked={report.includeDemo}
                className="h-4 w-4"
              />
              {t('includeDemo')}
            </label>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{t('customHint')}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm">
            {t('apply')}
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href={exportHref} data-testid="analytics-export">
              {t('exportCsv')}
            </a>
          </Button>
          <p className="text-xs text-muted-foreground">
            {t('rangeSummary', {
              from: report.range.from,
              to: report.range.to,
              prevFrom: report.previousRange.from,
              prevTo: report.previousRange.to,
            })}
          </p>
        </div>
        {error ? (
          <p
            role="alert"
            className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {error}
          </p>
        ) : null}
      </form>

      {report.isEmpty ? (
        <p className="rounded-xl border border-border bg-surface-white p-8 text-center text-sm text-muted-foreground">
          {t('empty')}
        </p>
      ) : null}

      <section aria-labelledby="an-kpis" className="flex flex-col gap-3">
        <h2 id="an-kpis" className="font-heading text-lg font-bold text-primary">
          {t('kpiHeading')}
        </h2>
        <div className="grid gap-3 grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            testId="kpi-requested"
            label={t('kpiRequested')}
            value={String(k.bookingsRequested)}
            delta={d.bookingsRequested}
          />
          <KpiCard
            label={t('kpiAccepted')}
            value={String(k.bookingsAccepted)}
            delta={d.bookingsAccepted}
          />
          <KpiCard
            testId="kpi-completed"
            label={t('kpiCompleted')}
            value={String(k.bookingsCompleted)}
            delta={d.bookingsCompleted}
          />
          <KpiCard
            label={t('kpiCancelled')}
            value={String(k.bookingsCancelled)}
            delta={d.bookingsCancelled}
          />
          <KpiCard
            label={t('kpiRejected')}
            value={String(k.bookingsRejected)}
            delta={d.bookingsRejected}
          />
          <KpiCard
            label={t('kpiCompletionRate')}
            value={pct(k.completionRate)}
            note={t('kpiCompletionRateNote', { previous: pct(report.previous.completionRate) })}
          />
          <KpiCard
            testId="kpi-gmv"
            label={t('kpiGmv')}
            value={formatInrFromPaise(k.gmvPaise)}
            delta={d.gmvPaise}
          />
          <KpiCard
            label={t('kpiAverageFare')}
            value={formatInrFromPaise(k.averageFarePaise)}
            delta={d.averageFarePaise}
          />
          <KpiCard
            label={t('kpiRefunds')}
            value={formatInrFromPaise(k.refundsPaise)}
            note={t('kpiRefundsCount', { count: k.refundsCount })}
            delta={d.refundsPaise}
          />
          <KpiCard
            testId="kpi-commission"
            label={t('kpiCommission')}
            value={formatInrFromPaise(k.commissionPaise)}
            delta={d.commissionPaise}
          />
          <KpiCard
            label={t('kpiDriverNet')}
            value={formatInrFromPaise(k.driverNetPayablePaise)}
            delta={d.driverNetPayablePaise}
          />
          <KpiCard
            label={t('kpiCash')}
            value={formatInrFromPaise(k.cashPaise)}
            note={t('kpiTrips', { count: k.cashTrips })}
          />
          <KpiCard
            label={t('kpiOnline')}
            value={formatInrFromPaise(k.onlinePaise)}
            note={t('kpiTrips', { count: k.onlineTrips })}
          />
          <KpiCard
            label={t('kpiNewCustomers')}
            value={String(k.newCustomers)}
            delta={d.newCustomers}
          />
          <KpiCard label={t('kpiNewDrivers')} value={String(k.newDrivers)} delta={d.newDrivers} />
          <KpiCard
            label={t('kpiActiveDrivers')}
            value={String(k.activeDrivers)}
            delta={d.activeDrivers}
          />
          <KpiCard label={t('kpiPrepayPaid')} value={String(k.prepayPaid)} />
          <KpiCard label={t('kpiPrepayRefunded')} value={String(k.prepayRefunded)} />
          <KpiCard label={t('kpiPrepayExpired')} value={String(k.prepayExpired)} />
          <KpiCard
            label={t('kpiLiability')}
            value={formatInrFromPaise(report.snapshot.pendingSettlementLiabilityPaise)}
            note={t('snapshotNote')}
          />
          <KpiCard
            label={t('kpiCashDue')}
            value={formatInrFromPaise(report.snapshot.cashCommissionDuePaise)}
            note={t('snapshotNote')}
          />
        </div>
      </section>

      <section className={card} aria-labelledby="an-daily">
        <h2 id="an-daily" className="font-heading text-lg font-bold text-primary">
          {t('dailyHeading')}
        </h2>
        <DailyChart daily={report.daily} />
        <div className="max-h-96 overflow-auto rounded-lg border border-border">
          <table className="w-full min-w-[480px]">
            <caption className="sr-only">{t('dailyHeading')}</caption>
            <thead className="sticky top-0 bg-surface-white">
              <tr>
                <th scope="col" className={th}>
                  {t('colDate')}
                </th>
                <th scope="col" className={th}>
                  {t('colBookings')}
                </th>
                <th scope="col" className={th}>
                  {t('colCompleted')}
                </th>
                <th scope="col" className={th}>
                  {t('colGmv')}
                </th>
                <th scope="col" className={th}>
                  {t('colCommission')}
                </th>
              </tr>
            </thead>
            <tbody>
              {report.daily.map((row) => (
                <tr key={row.date} className="border-t border-border">
                  <th scope="row" className={`${td} text-start font-normal`}>
                    {row.date}
                  </th>
                  <td className={td}>{row.bookings}</td>
                  <td className={td}>{row.completed}</td>
                  <td className={td}>{formatInrFromPaise(row.gmvPaise)}</td>
                  <td className={td}>{formatInrFromPaise(row.commissionPaise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={card} aria-labelledby="an-status">
          <h2 id="an-status" className="font-heading text-lg font-bold text-primary">
            {t('statusHeading')}
          </h2>
          <table className="w-full">
            <caption className="sr-only">{t('statusHeading')}</caption>
            <thead>
              <tr>
                <th scope="col" className={th}>
                  {t('colStatus')}
                </th>
                <th scope="col" className={th}>
                  {t('colCount')}
                </th>
              </tr>
            </thead>
            <tbody>
              {report.bookingsByStatus.map((s) => (
                <tr key={s.status} className="border-t border-border">
                  <th scope="row" className={`${td} text-start font-normal`}>
                    {t(`status_${s.status}`)}
                  </th>
                  <td className={td}>{s.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <TopTable
          id="an-top-trips"
          heading={t('topTripsHeading')}
          rows={report.topByTrips}
          primary="trips"
        />
      </div>
      <TopTable
        id="an-top-earn"
        heading={t('topEarningsHeading')}
        rows={report.topByEarnings}
        primary="earnings"
      />
    </div>
  );
}

function TopTable({
  id,
  heading,
  rows,
  primary,
}: {
  id: string;
  heading: string;
  rows: AnalyticsReportDto['topByTrips'];
  primary: 'trips' | 'earnings';
}) {
  const t = useTranslations('adminAnalytics');
  const th = 'px-2 py-2 text-start text-xs font-semibold text-muted-foreground whitespace-nowrap';
  const td = 'px-2 py-2 text-sm tabular-nums';
  return (
    <section
      className="rounded-xl border border-border bg-surface-white p-4 flex flex-col gap-3 min-w-0"
      aria-labelledby={id}
    >
      <h2 id={id} className="font-heading text-lg font-bold text-primary">
        {heading}
      </h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('noRows')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <caption className="sr-only">{heading}</caption>
            <thead>
              <tr>
                <th scope="col" className={th}>
                  {t('colRank')}
                </th>
                <th scope="col" className={th}>
                  {t('colDriver')}
                </th>
                <th scope="col" className={th}>
                  {primary === 'trips' ? t('colTrips') : t('colNetEarnings')}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.driverProfileId} className="border-t border-border">
                  <td className={td}>{i + 1}</td>
                  <th scope="row" className={`${td} text-start font-normal`}>
                    {r.name}
                  </th>
                  <td className={td}>
                    {primary === 'trips'
                      ? r.completedTrips
                      : formatInrFromPaise(r.netEarningsPaise)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
