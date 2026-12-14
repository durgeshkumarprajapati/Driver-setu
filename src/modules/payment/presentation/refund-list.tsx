import { Undo2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { EmptyState } from '@/components/common/empty-state';
import type {
  RefundTrackingDto,
  RefundTrackingSummary,
} from '@/modules/payment/domain/refund-tracking';
import { RefundTracker } from '@/modules/payment/presentation/refund-tracker';
import { formatInrFromPaise } from '@/shared/utils/format';

/** "Refunds" section of /customer/payments: totals + one tracker row per refund. */
export function RefundList({
  refunds,
  summary,
}: {
  refunds: RefundTrackingDto[];
  summary: RefundTrackingSummary;
}) {
  const t = useTranslations('refundTracking');

  return (
    <section
      className="rounded-xl border border-border bg-surface-white overflow-hidden"
      aria-labelledby="refunds-heading"
      data-testid="refund-list"
    >
      <div className="border-b border-border p-6">
        <h2 id="refunds-heading" className="font-heading text-lg font-bold text-primary">
          {t('sectionTitle')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('sectionDesc')}</p>
      </div>

      <div className="space-y-4 p-6">
        {refunds.length === 0 ? (
          <EmptyState
            title={t('emptyTitle')}
            description={t('emptyDesc')}
            icon={<Undo2 className="h-6 w-6" aria-hidden="true" />}
          />
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-border p-3">
                <dt className="text-xs text-muted-foreground">{t('totalRefunded')}</dt>
                <dd
                  className="font-heading text-lg font-bold text-primary tabular-nums"
                  data-testid="refund-total-refunded"
                >
                  {formatInrFromPaise(summary.totalRefundedPaise)}
                </dd>
              </div>
              <div className="rounded-lg border border-border p-3">
                <dt className="text-xs text-muted-foreground">{t('totalPending')}</dt>
                <dd
                  className="font-heading text-lg font-bold text-primary tabular-nums"
                  data-testid="refund-total-pending"
                >
                  {formatInrFromPaise(summary.pendingPaise + summary.failedPaise)}
                </dd>
              </div>
            </dl>
            <RefundTracker refunds={refunds} showBookingLink />
          </>
        )}
      </div>
    </section>
  );
}
