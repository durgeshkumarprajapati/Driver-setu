import { getTranslations } from 'next-intl/server';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getBookingPolicySettings } from '@/modules/booking/infrastructure/booking-policy-settings';
import { CustomerBookingPolicyActions } from '@/modules/booking/presentation/customer-booking-policy-actions';
import { getCurrentSession } from '@/modules/identity';
import { prisma } from '@/shared/database/prisma';
import { formatInrFromPaise } from '@/shared/utils/format';

const END_REASON_KEYS = {
  DRIVER_DECLINED: 'endReasonDriverDeclined',
  CUSTOMER_CANCELLED: 'endReasonCustomerCancelled',
  CUSTOMER_LATE_CANCELLED: 'endReasonCustomerLateCancelled',
  DRIVER_CANCELLED: 'endReasonDriverCancelled',
  CUSTOMER_NO_SHOW: 'endReasonCustomerNoShow',
  DRIVER_NO_SHOW: 'endReasonDriverNoShow',
  EXPIRED_UNANSWERED: 'endReasonExpiredUnanswered',
  PAYMENT_NOT_COMPLETED: 'endReasonPaymentNotCompleted',
} as const;

/**
 * Customer booking detail: the live cancellation policy sentence (numbers come from the current settings),
 * the cancel / no-show actions for an open booking, and how a closed booking ended with the fee and refund.
 * Ownership is enforced again here (the row must belong to the signed-in customer).
 */
export async function BookingPolicySection({ bookingId }: { bookingId: string }) {
  const session = await getCurrentSession();
  if (!session) return null;
  const customerUserId = session.userId;
  const [t, settings, booking] = await Promise.all([
    getTranslations('bookingPolicy'),
    getBookingPolicySettings(),
    prisma.booking.findFirst({
      where: { id: bookingId, customerUserId },
      select: {
        status: true,
        endReason: true,
        cancellationFeePaise: true,
        prepayment: { select: { status: true, refundAmountPaise: true, amountPaise: true } },
        trip: { select: { status: true } },
      },
    }),
  ]);
  if (!booking) return null;

  const open = booking.status === 'REQUESTED' || booking.status === 'ACCEPTED';
  const tripStarted =
    booking.trip?.status === 'TRIP_IN_PROGRESS' || booking.trip?.status === 'TRIP_COMPLETED';
  const refundPaise =
    booking.prepayment && booking.prepayment.status !== 'CREATED' && booking.endReason
      ? (booking.prepayment.refundAmountPaise ??
        booking.prepayment.amountPaise - booking.cancellationFeePaise)
      : null;

  return (
    <Card data-testid="detail-policy">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{t('policyTitle')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground" data-testid="detail-policy-sentence">
          {t('cancelPolicySentence', {
            hours: settings.freeCancelHoursBeforeStart,
            percent: settings.lateCancelFeePercent,
          })}
        </p>
        {open && !tripStarted ? (
          <CustomerBookingPolicyActions bookingId={bookingId} canCancel />
        ) : null}
        {booking.endReason ? (
          <dl className="space-y-1" data-testid="detail-policy-outcome">
            <div className="flex justify-between gap-4">
              <dt className="font-semibold text-muted-foreground">{t('outcomeReason')}</dt>
              <dd className="text-end">{t(END_REASON_KEYS[booking.endReason])}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="font-semibold text-muted-foreground">{t('outcomeFee')}</dt>
              <dd className="tabular-nums text-end">
                {booking.cancellationFeePaise > 0
                  ? formatInrFromPaise(booking.cancellationFeePaise)
                  : t('outcomeNoFee')}
              </dd>
            </div>
            {refundPaise !== null ? (
              <div className="flex justify-between gap-4">
                <dt className="font-semibold text-muted-foreground">{t('outcomeRefund')}</dt>
                <dd className="tabular-nums text-end">{formatInrFromPaise(refundPaise)}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}
      </CardContent>
    </Card>
  );
}
