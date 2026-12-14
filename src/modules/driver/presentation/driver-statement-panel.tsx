import { useLocale, useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { DriverStatementDto } from '@/modules/driver/infrastructure/driver-statement-repository';
import { formatInrFromPaise } from '@/shared/utils/format';

const FIELD =
  'flex h-10 w-full rounded-lg border border-input bg-surface-white px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function DriverStatementPanel({
  statement,
  error,
}: {
  statement: DriverStatementDto;
  error?: string | null;
}) {
  const t = useTranslations('driverStatement');
  const tw = useTranslations('payoutWorkflow');
  const locale = useLocale();
  const fmt = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleDateString(locale, {
          timeZone: 'Asia/Kolkata',
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      : '—';
  const tot = statement.totals;
  const card = 'rounded-xl border border-border bg-surface-white p-4 flex flex-col gap-3 min-w-0';
  const th = 'px-2 py-2 text-start text-xs font-semibold text-muted-foreground whitespace-nowrap';
  const td = 'px-2 py-2 text-sm tabular-nums whitespace-nowrap';
  const qs = new URLSearchParams({
    period: statement.range.preset,
    from: statement.range.from,
    to: statement.range.to,
  });

  const rows: { key: string; label: string; value: number }[] = [
    { key: 'gross', label: t('totalGross'), value: tot.grossPaise },
    { key: 'commission', label: t('totalCommission'), value: tot.commissionPaise },
    { key: 'netOnline', label: t('totalNetOnline'), value: tot.netOnlinePaise },
    { key: 'cash', label: t('totalCash'), value: tot.cashCollectedPaise },
    { key: 'cashDue', label: t('totalCashDue'), value: tot.cashCommissionDuePaise },
    { key: 'refunds', label: t('totalRefundAdjustments'), value: tot.refundAdjustmentsPaise },
    { key: 'pending', label: t('totalPending'), value: tot.pendingSettlementPaise },
    { key: 'settled', label: t('totalSettled'), value: tot.settledInPeriodPaise },
    { key: 'fees', label: tw('statementFeeEarnings'), value: tot.feeEarningsPaise },
    {
      key: 'duesOutstanding',
      label: tw('statementDuesOutstanding'),
      value: tot.cashDuesOutstandingPaise,
    },
    {
      key: 'duesRecovered',
      label: tw('statementDuesRecovered'),
      value: tot.cashDuesRecoveredInPeriodPaise,
    },
  ];

  return (
    <section className={card} aria-labelledby="stmt-heading" data-testid="driver-statement">
      <h2 id="stmt-heading" className="font-heading text-base font-bold text-primary">
        {t('heading')}
      </h2>

      <form
        method="get"
        className="grid gap-3 sm:grid-cols-4 items-end"
        aria-label={t('periodLabel')}
      >
        <div className="space-y-1.5">
          <label htmlFor="stmt-period" className="text-sm font-medium text-foreground">
            {t('periodLabel')}
          </label>
          <select
            id="stmt-period"
            name="period"
            defaultValue={statement.range.preset}
            className={FIELD}
          >
            <option value="this_month">{t('periodThisMonth')}</option>
            <option value="last_month">{t('periodLastMonth')}</option>
            <option value="custom">{t('periodCustom')}</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="stmt-from" className="text-sm font-medium text-foreground">
            {t('fromLabel')}
          </label>
          <input
            id="stmt-from"
            name="from"
            type="date"
            defaultValue={statement.range.from}
            className={FIELD}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="stmt-to" className="text-sm font-medium text-foreground">
            {t('toLabel')}
          </label>
          <input
            id="stmt-to"
            name="to"
            type="date"
            defaultValue={statement.range.to}
            className={FIELD}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm">
            {t('apply')}
          </Button>
          <Button asChild variant="outline" size="sm">
            <a
              href={`/api/driver/statement/export?${qs.toString()}`}
              data-testid="statement-export"
            >
              {t('exportCsv')}
            </a>
          </Button>
        </div>
      </form>
      <p className="text-xs text-muted-foreground">
        {t('rangeSummary', { from: statement.range.from, to: statement.range.to })}
      </p>
      {error ? (
        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <dl className="grid gap-2 grid-cols-1 min-[420px]:grid-cols-2">
        {rows.map((r) => (
          <div
            key={r.key}
            className="rounded-lg border border-border bg-background p-3 flex items-center justify-between gap-2"
          >
            <dt className="text-sm text-muted-foreground">{r.label}</dt>
            <dd className="font-heading text-base font-bold text-primary tabular-nums">
              {formatInrFromPaise(r.value)}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">{t('cashNote')}</p>

      <h3 className="font-heading text-sm font-bold text-primary">{t('ledgerHeading')}</h3>
      {statement.entries.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">{t('emptyLedger')}</p>
      ) : (
        <div className="max-h-96 overflow-auto rounded-lg border border-border">
          <table className="w-full min-w-[560px]">
            <caption className="sr-only">{t('ledgerHeading')}</caption>
            <thead className="sticky top-0 bg-surface-white">
              <tr>
                <th scope="col" className={th}>
                  {t('colDate')}
                </th>
                <th scope="col" className={th}>
                  {t('colBooking')}
                </th>
                <th scope="col" className={th}>
                  {t('colMethod')}
                </th>
                <th scope="col" className={th}>
                  {t('colGross')}
                </th>
                <th scope="col" className={th}>
                  {t('colCommission')}
                </th>
                <th scope="col" className={th}>
                  {t('colNet')}
                </th>
                <th scope="col" className={th}>
                  {t('colStatus')}
                </th>
              </tr>
            </thead>
            <tbody>
              {statement.entries.map((e) => (
                <tr key={e.id} className="border-t border-border">
                  <td className={td}>{fmt(e.tripDate)}</td>
                  <th scope="row" className={`${td} text-start font-mono text-xs font-normal`}>
                    {e.bookingRef}
                    {e.entryType === 'REFUND_ADJUSTMENT' ? ` · ${t('refundTag')}` : ''}
                  </th>
                  <td className={td}>{t(`method_${e.paymentMethod}`)}</td>
                  <td className={td}>{formatInrFromPaise(e.grossAmountPaise)}</td>
                  <td className={td}>{formatInrFromPaise(e.commissionPaise)}</td>
                  <td className={td}>{formatInrFromPaise(e.driverNetPaise)}</td>
                  <td className={td}>{t(`status_${e.status}`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {statement.entriesTruncated ? (
        <p className="text-xs text-muted-foreground">{t('truncated')}</p>
      ) : null}

      <h3 className="font-heading text-sm font-bold text-primary">{tw('statementFeesHeading')}</h3>
      {statement.fees.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">{tw('statementFeesEmpty')}</p>
      ) : (
        <div className="max-h-72 overflow-auto rounded-lg border border-border">
          <table className="w-full min-w-[520px]" data-testid="statement-fees">
            <caption className="sr-only">{tw('statementFeesHeading')}</caption>
            <thead className="sticky top-0 bg-surface-white">
              <tr>
                <th scope="col" className={th}>
                  {t('colDate')}
                </th>
                <th scope="col" className={th}>
                  {t('colBooking')}
                </th>
                <th scope="col" className={th}>
                  {tw('colFeeKind')}
                </th>
                <th scope="col" className={th}>
                  {t('colGross')}
                </th>
                <th scope="col" className={th}>
                  {t('colCommission')}
                </th>
                <th scope="col" className={th}>
                  {t('colNet')}
                </th>
                <th scope="col" className={th}>
                  {t('colStatus')}
                </th>
              </tr>
            </thead>
            <tbody>
              {statement.fees.map((f) => (
                <tr key={f.id} className="border-t border-border">
                  <td className={td}>{fmt(f.createdAt)}</td>
                  <th scope="row" className={`${td} text-start font-mono text-xs font-normal`}>
                    {f.bookingRef}
                  </th>
                  <td className={td}>{tw(`feeKind_${f.kind}`)}</td>
                  <td className={td}>{formatInrFromPaise(f.feePaise)}</td>
                  <td className={td}>{formatInrFromPaise(f.commissionPaise)}</td>
                  <td className={td}>{formatInrFromPaise(f.driverNetPaise)}</td>
                  <td className={td}>{tw(`feeStatus_${f.status}`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3 className="font-heading text-sm font-bold text-primary">{t('payoutsHeading')}</h3>
      {statement.payouts.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">{t('emptyPayouts')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {statement.payouts.map((p) => (
            <li
              key={p.id}
              className="rounded-lg border border-border bg-background p-3 flex flex-wrap items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <p className="font-mono text-xs text-muted-foreground break-all">{p.payoutRef}</p>
                <p className="font-heading text-base font-bold text-primary tabular-nums">
                  {formatInrFromPaise(p.amountPaise)}
                </p>
                {p.cashDuesRecoveredPaise > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {tw('duesRecoveredInPayout', {
                      amount: formatInrFromPaise(p.cashDuesRecoveredPaise),
                    })}
                  </p>
                ) : null}
                {p.status === 'SETTLED' ? (
                  <p className="text-xs text-muted-foreground">
                    {t('settledOn', { date: fmt(p.settledAt) })}
                    {p.manualReference ? ` · ${t('bankReference')}: ${p.manualReference}` : ''}
                  </p>
                ) : null}
              </div>
              <Badge
                variant={
                  p.status === 'SETTLED'
                    ? 'success'
                    : p.status === 'FAILED'
                      ? 'destructive'
                      : 'gold'
                }
              >
                {t(`payoutStatus_${p.status}`)}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
