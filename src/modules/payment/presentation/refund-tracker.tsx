import { CheckCircle2, Circle, CircleAlert, Loader2 } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import {
  refundStepIndex,
  type RefundReasonCode,
  type RefundTrackingDto,
} from '@/modules/payment/domain/refund-tracking';
import { cn } from '@/shared/utils/cn';
import { formatInrFromPaise } from '@/shared/utils/format';

/**
 * Step display of one or more refunds: Requested -> Processing -> Refunded, or Failed with an
 * automatic-retry note. Used on the booking detail page and (via RefundList) on /customer/payments.
 * No bank timeline is promised: how long the money takes to arrive depends on the customer's bank.
 */
export function RefundTracker({
  refunds,
  showBookingLink = false,
}: {
  refunds: RefundTrackingDto[];
  showBookingLink?: boolean;
}) {
  const t = useTranslations('refundTracking');
  const format = useFormatter();

  function reasonText(code: RefundReasonCode): string {
    switch (code) {
      case 'DRIVER_DECLINED':
        return t('reasonDriverDeclined');
      case 'CUSTOMER_CANCELLED':
        return t('reasonCustomerCancelled');
      case 'PAYMENT_CLOSED_BOOKING':
        return t('reasonPaymentClosedBooking');
      default:
        return t('reasonOther');
    }
  }

  function fmt(iso: string): string {
    return format.dateTime(new Date(iso), {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Kolkata',
    });
  }

  const steps = [t('stepRequested'), t('stepProcessing'), t('stepRefunded')];

  return (
    <ul className="space-y-3" aria-label={t('listAria')} data-testid="refund-tracker">
      {refunds.map((r) => {
        const current = refundStepIndex(r.status);
        const failed = r.status === 'FAILED';
        return (
          <li
            key={r.id}
            className="rounded-xl border border-border bg-surface-white p-4 space-y-3"
            data-testid={`refund-${r.id}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-0.5">
                <p className="font-heading text-base font-bold text-primary tabular-nums">
                  {formatInrFromPaise(r.amountPaise)}
                </p>
                <p className="text-xs text-muted-foreground">{reasonText(r.reasonCode)}</p>
                <p className="text-xs text-muted-foreground">
                  {showBookingLink ? (
                    <Link
                      href={`/customer/bookings/${r.bookingId}`}
                      className="font-mono font-semibold text-primary underline-offset-2 hover:underline"
                    >
                      {t('bookingRefLabel')}: {r.bookingRef}
                    </Link>
                  ) : (
                    <span className="font-mono">
                      {t('bookingRefLabel')}: {r.bookingRef}
                    </span>
                  )}
                </p>
              </div>
              <Badge
                variant={
                  r.status === 'REFUNDED'
                    ? 'success'
                    : r.status === 'FAILED'
                      ? 'destructive'
                      : 'gold'
                }
                data-testid={`refund-status-${r.status}`}
              >
                {r.status === 'REFUNDED'
                  ? t('statusRefunded')
                  : r.status === 'FAILED'
                    ? t('statusFailed')
                    : t('statusProcessing')}
              </Badge>
            </div>

            {failed ? (
              <p
                className="flex items-start gap-2 rounded-lg bg-destructive-container/60 px-3 py-2 text-xs font-medium text-[#68000b]"
                role="status"
              >
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t('failedRetryNote')}</span>
              </p>
            ) : (
              <ol className="grid grid-cols-3 gap-2" aria-label={t('stepsAria')}>
                {steps.map((label, idx) => {
                  const done = idx < current || (idx === current && r.status === 'REFUNDED');
                  const active = idx === current && r.status !== 'REFUNDED';
                  return (
                    <li
                      key={label}
                      aria-current={active ? 'step' : undefined}
                      className={cn(
                        'flex flex-col items-center gap-1 rounded-lg border px-2 py-2 text-center text-xs font-semibold',
                        done
                          ? 'border-success/40 bg-success-container/60 text-[#003822]'
                          : active
                            ? 'border-accent bg-accent-container text-primary'
                            : 'border-border bg-surface-white text-muted-foreground'
                      )}
                    >
                      {done ? (
                        <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
                      ) : active ? (
                        <Loader2 className="h-4 w-4 text-primary" aria-hidden="true" />
                      ) : (
                        <Circle className="h-4 w-4 text-muted-grey" aria-hidden="true" />
                      )}
                      <span>{label}</span>
                    </li>
                  );
                })}
              </ol>
            )}

            <dl className="grid grid-cols-1 gap-1 text-xs text-muted-foreground sm:grid-cols-2">
              <div>
                <dt className="inline font-semibold">{t('requestedOn')}: </dt>
                <dd className="inline">{fmt(r.initiatedAt)}</dd>
              </div>
              {r.processedAt ? (
                <div>
                  <dt className="inline font-semibold">{t('refundedOn')}: </dt>
                  <dd className="inline">{fmt(r.processedAt)}</dd>
                </div>
              ) : null}
              <div className="sm:col-span-2">
                <dt className="inline font-semibold">{t('destinationLabel')}: </dt>
                <dd className="inline">{t('destinationOriginal')}</dd>
              </div>
            </dl>
            <p className="text-xs text-muted-foreground">{t('bankTimeNote')}</p>
          </li>
        );
      })}
    </ul>
  );
}
