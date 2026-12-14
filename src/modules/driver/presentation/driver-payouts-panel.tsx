'use client';

import { ReceiptText } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { DriverPayoutHistoryDto } from '@/modules/driver/infrastructure/driver-earnings-repository';
import { Badge } from '@/components/ui/badge';
import { PayoutAccountCard } from '@/modules/payout-workflow/presentation/payout-account-card';
import { formatInrFromPaise } from '@/shared/utils/format';

interface DriverPayoutsPanelProps {
  history: DriverPayoutHistoryDto;
}

/**
 * Stitch "Payout & tax settings" layout, limited to what exists. Real data: payout account (masked),
 * settlement balance, cash-commission dues, cancellation-fee earnings and payout history. Payout
 * schedule options/fees, PAN, TDS rate and Form 16A from the design are NOT offered: tax handling is
 * pending OBD-03, and transfers are manual (admin enters the bank UTR); there is no automatic payout
 * provider or bank-account verification yet.
 */
export function DriverPayoutsPanel({ history }: DriverPayoutsPanelProps) {
  const t = useTranslations('earnings');
  const tDash = useTranslations('driverDash');
  const tw = useTranslations('payoutWorkflow');

  const card = 'rounded-xl border border-border bg-surface-white p-4 flex flex-col gap-3';

  return (
    <div className="flex flex-col gap-4">
      <PayoutAccountCard initial={history.payoutAccount} />

      <section className={card}>
        <h2 className="font-heading text-base font-bold text-primary">
          {tDash('settlementBalanceTitle')}
        </h2>
        <div className="rounded-lg border border-border bg-background p-3 flex items-center justify-between gap-2">
          <span className="text-sm text-muted-foreground">{t('pendingSettlementLabel')}</span>
          <span className="font-heading text-base font-bold text-primary tabular-nums">
            {formatInrFromPaise(history.pendingSettlementPaise)}
          </span>
        </div>
        <div className="rounded-lg border border-border bg-background p-3 flex items-center justify-between gap-2">
          <span className="text-sm text-muted-foreground">{t('settledLabel')}</span>
          <span className="font-heading text-base font-bold text-success tabular-nums">
            {formatInrFromPaise(history.totalSettledPaise)}
          </span>
        </div>
        {history.feeEarningsPendingPaise > 0 ? (
          <div className="rounded-lg border border-border bg-background p-3 flex items-center justify-between gap-2">
            <span className="text-sm text-muted-foreground">{tw('feeEarningsLabel')}</span>
            <span className="font-heading text-base font-bold text-primary tabular-nums">
              {formatInrFromPaise(history.feeEarningsPendingPaise)}
            </span>
          </div>
        ) : null}
        {history.cashNetPaise > 0 || history.cashCommissionDuePaise > 0 ? (
          <>
            <div className="rounded-lg border border-border bg-background p-3 flex items-center justify-between gap-2">
              <span className="text-sm text-muted-foreground">{t('cashCollectedLabel')}</span>
              <span className="font-heading text-base font-bold text-primary tabular-nums">
                {formatInrFromPaise(history.cashNetPaise)}
              </span>
            </div>
            <div className="rounded-lg border border-border bg-background p-3 flex items-center justify-between gap-2">
              <span className="text-sm text-muted-foreground">{t('commissionDueLabel')}</span>
              <span className="font-heading text-base font-bold text-primary tabular-nums">
                {formatInrFromPaise(history.cashCommissionDuePaise)}
              </span>
            </div>
            <div className="rounded-lg border border-border bg-background p-3 flex items-center justify-between gap-2">
              <span className="text-sm text-muted-foreground">{tw('duesRecoveredLabel')}</span>
              <span className="font-heading text-base font-bold text-primary tabular-nums">
                {formatInrFromPaise(history.cashDuesRecoveredPaise)}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">{tw('recoveryNote')}</p>
          </>
        ) : null}
      </section>

      <section className={card}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-heading text-base font-bold text-primary">{tDash('taxTitle')}</h2>
          <Badge variant="outline" className="shrink-0">
            {tDash('taxBadge')}
          </Badge>
        </div>
        <p className="text-sm text-muted-foreground">{tDash('taxNotice')}</p>
        <p className="rounded-lg border border-border bg-background px-3 py-2 text-xs text-muted-foreground">
          {t('obd03Notice')}
        </p>
      </section>

      <section className={card}>
        <div className="flex items-center gap-2">
          <ReceiptText className="h-4 w-4 text-primary" aria-hidden="true" />
          <h2 className="font-heading text-base font-bold text-primary">
            {tDash('settlementHistoryTitle')}
          </h2>
        </div>
        {history.payouts.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('emptyPayouts')}</p>
        ) : (
          history.payouts.map((p) => (
            <div
              key={p.id}
              className="rounded-lg border border-border bg-background p-3 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="font-mono text-xs text-muted-foreground break-all">
                  {p.payoutRef} · {p.providerName}
                </p>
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
                {p.feeCount > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {tw('feesInPayout', {
                      amount: formatInrFromPaise(p.feeNetPaise),
                      count: p.feeCount,
                    })}
                  </p>
                ) : null}
                {p.manualReference ? (
                  <p className="text-xs text-muted-foreground break-all">
                    {tw('bankReference')}: <span className="font-mono">{p.manualReference}</span>
                  </p>
                ) : null}
              </div>
              <Badge
                className="shrink-0"
                variant={
                  p.status === 'SETTLED'
                    ? 'success'
                    : p.status === 'FAILED'
                      ? 'destructive'
                      : 'gold'
                }
              >
                {t(`payout${p.status}`)}
              </Badge>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
