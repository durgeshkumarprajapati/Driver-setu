'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type {
  DriverEarningsSummaryDto,
  DriverPeriodEarningsDto,
} from '@/modules/driver/infrastructure/driver-earnings-repository';
import { Badge } from '@/components/ui/badge';
import { formatInrFromPaise } from '@/shared/utils/format';

interface DriverEarningsPanelProps {
  summary: DriverEarningsSummaryDto;
  period: DriverPeriodEarningsDto | null;
}

/**
 * Stitch "Earnings" section: navy month card (net / gross / commission / pending payout) and
 * "Recent settlements" rows. Amounts are integer paise from the immutable ledger; demo-derived rows
 * stay labelled and the OBD-03 notice is kept (tax/payout policy is unresolved).
 */
export function DriverEarningsPanel({ summary, period }: DriverEarningsPanelProps) {
  const t = useTranslations('earnings');
  const tDash = useTranslations('driverDash');

  const month = period?.monthPaise ?? 0;
  const gross = period?.monthGrossPaise ?? 0;
  const commission = period?.monthCommissionPaise ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-2xl bg-primary text-primary-foreground p-6 flex flex-col gap-3">
        <span className="text-xs text-primary-foreground/80">{tDash('netMonthLabel')}</span>
        <h1 className="font-heading text-4xl font-bold text-accent tabular-nums break-words">
          {formatInrFromPaise(month)}
        </h1>
        <div className="grid grid-cols-3 gap-2 border-t border-primary-foreground/20 pt-3 text-xs">
          <div className="min-w-0">
            <p className="text-primary-foreground/80">{tDash('grossFare')}</p>
            <p className="font-semibold tabular-nums break-words">{formatInrFromPaise(gross)}</p>
          </div>
          <div className="min-w-0">
            <p className="text-primary-foreground/80">{tDash('commission')}</p>
            <p className="font-semibold tabular-nums break-words">
              {commission > 0 ? '-' : ''}
              {formatInrFromPaise(commission)}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-primary-foreground/80">{tDash('pendingPayout')}</p>
            <p className="font-semibold text-accent tabular-nums break-words">
              {formatInrFromPaise(summary.pendingSettlementPaise)}
            </p>
          </div>
        </div>
        {period?.includesDemoData ? (
          <p className="text-xs text-primary-foreground/70">{tDash('demoNote')}</p>
        ) : null}
      </section>

      <p className="rounded-lg border border-border bg-surface-white px-4 py-3 text-xs text-muted-foreground">
        {t('obd03Notice')}
      </p>

      {summary.cashNetPaise > 0 || summary.cashCommissionDuePaise > 0 ? (
        <section className="rounded-xl border border-border bg-surface-white p-4 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="text-muted-foreground">{t('cashCollectedLabel')}</span>
            <span className="font-semibold tabular-nums">
              {formatInrFromPaise(summary.cashNetPaise)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="text-muted-foreground">{t('commissionDueLabel')}</span>
            <span className="font-semibold tabular-nums">
              {formatInrFromPaise(summary.cashCommissionDuePaise)}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">{t('cashNote')}</p>
        </section>
      ) : null}

      <section className="rounded-xl border border-border bg-surface-white p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-heading text-lg font-bold text-primary">
            {tDash('recentSettlements')}
          </h2>
          <Link
            href="/driver/payouts"
            className="lg:hidden text-xs font-semibold text-primary hover:underline"
          >
            {tDash('viewPayouts')}
          </Link>
        </div>

        {summary.entries.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">{t('emptyLedger')}</p>
        ) : (
          summary.entries.map((e) => (
            <div
              key={e.id}
              className="rounded-lg border border-border bg-background p-3 flex items-center justify-between gap-3"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-semibold text-primary break-words">
                  <span className="font-mono tabular-nums">{e.bookingRef}</span>
                </p>
                <p className="text-xs text-muted-foreground tabular-nums break-words">
                  {t('grossLabel')} {formatInrFromPaise(e.grossAmountPaise)} · {tDash('commission')}{' '}
                  {formatInrFromPaise(e.commissionPaise)} (
                  {(e.commissionBpsSnapshot / 100).toFixed(2)}%)
                </p>
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {e.isDemoDerived ? <Badge variant="outline">{tDash('demoDerived')}</Badge> : null}
                  {e.entryType === 'REFUND_ADJUSTMENT' ? (
                    <Badge variant="destructive">{tDash('refundAdjustment')}</Badge>
                  ) : null}
                </div>
              </div>
              <div className="text-end shrink-0">
                <p className="font-heading text-base font-bold text-primary tabular-nums">
                  {formatInrFromPaise(e.driverNetPaise)}
                </p>
                <Badge
                  variant={
                    e.status === 'SETTLED' || e.status === 'CASH_COLLECTED' ? 'success' : 'gold'
                  }
                >
                  {t(`status${e.status}`)}
                </Badge>
              </div>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
