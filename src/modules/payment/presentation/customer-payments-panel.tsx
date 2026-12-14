'use client';

import { CreditCard } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { PaymentDto } from '@/modules/payment/domain/payment-rules';
import { formatInrFromPaise } from '@/shared/utils/format';
import { EmptyState } from '@/components/common/empty-state';
import { Badge } from '@/components/ui/badge';

export function CustomerPaymentsPanel({ initialPayments }: { initialPayments: PaymentDto[] }) {
  const t = useTranslations('payment');
  const locale = useLocale();

  function statusBadge(status: PaymentDto['status']) {
    switch (status) {
      case 'CAPTURED':
        return <Badge variant="success">{t('statusCaptured')}</Badge>;
      case 'FAILED':
        return <Badge variant="destructive">{t('statusFailed')}</Badge>;
      case 'REFUNDED':
        return <Badge variant="outline">{t('statusRefunded')}</Badge>;
      case 'PARTIALLY_REFUNDED':
        return <Badge variant="gold">{t('statusPartiallyRefunded')}</Badge>;
      case 'REFUND_PENDING':
        return <Badge variant="gold">{t('statusRefundPending')}</Badge>;
      case 'PENDING':
        return <Badge variant="gold">{t('statusPending')}</Badge>;
      case 'AUTHORIZED':
        return <Badge variant="gold">{t('statusAuthorized')}</Badge>;
      default:
        return <Badge variant="outline">{t('statusCreated')}</Badge>;
    }
  }

  return (
    <section className="bg-surface-white rounded-xl border border-border overflow-hidden">
      <div className="p-6 border-b border-border flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-heading text-lg font-bold text-primary">{t('receiptsTitle')}</h2>
        {initialPayments.length > 0 ? (
          <span className="text-xs text-muted-foreground tabular-nums">
            {t('receiptsCount', { count: initialPayments.length })}
          </span>
        ) : null}
      </div>

      {initialPayments.length === 0 ? (
        <div className="p-6">
          <EmptyState
            title={t('noPaymentsTitle')}
            description={t('noPaymentsDesc')}
            icon={<CreditCard className="h-6 w-6" aria-hidden="true" />}
          />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                {(['bookingRefLabel', 'dateLabel', 'providerLabel', 'amountLabel'] as const).map(
                  (c) => (
                    <th key={c} scope="col" className="py-3 px-4 text-start font-medium">
                      {t(c)}
                    </th>
                  )
                )}
                <th scope="col" className="py-3 px-4 text-start font-medium">
                  {t('statusLabel')}
                </th>
                <th scope="col" className="py-3 px-4 text-end font-medium">
                  {t('receiptLabel')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {initialPayments.map((p) => (
                <tr key={p.id} data-testid={`payment-card-${p.paymentRef}`}>
                  <td className="py-3 px-4 font-mono text-xs tabular-nums whitespace-nowrap">
                    {p.bookingRef}
                    <span className="block text-[11px] text-muted-foreground">{p.paymentRef}</span>
                  </td>
                  <td className="py-3 px-4 text-muted-foreground tabular-nums whitespace-nowrap">
                    {new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
                      new Date(p.capturedAt ?? p.createdAt)
                    )}
                  </td>
                  <td className="py-3 px-4 uppercase text-xs">{p.provider}</td>
                  <td className="py-3 px-4 font-semibold text-primary tabular-nums whitespace-nowrap">
                    {formatInrFromPaise(p.amountPaise)}
                    {p.refundedPaise > 0 ? (
                      <span className="block text-[11px] font-normal text-muted-foreground">
                        {t('refundedLabel')}: {formatInrFromPaise(p.refundedPaise)}
                      </span>
                    ) : null}
                  </td>
                  <td className="py-3 px-4">{statusBadge(p.status)}</td>
                  <td className="py-3 px-4 text-end">
                    <Link
                      href={`/customer/payments/${p.id}`}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      {t('viewReceipt')}
                    </Link>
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
