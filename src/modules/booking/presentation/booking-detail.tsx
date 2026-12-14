import type { ReactNode } from 'react';
import { Star } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type {
  BookingDetailDto,
  BookingDisplayStatus,
  BookingTimelineCode,
} from '@/modules/booking/domain/booking-history';
import { BookingChat } from '@/modules/chat/presentation/booking-chat';
import { BookingPolicySection } from '@/modules/booking/presentation/booking-policy-section';
import { RescheduleControls } from '@/modules/booking/presentation/reschedule-controls';
import { RefundTracker } from '@/modules/payment/presentation/refund-tracker';
import { formatInrFromPaise } from '@/shared/utils/format';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
      <dt className="text-xs font-semibold text-muted-foreground">{label}</dt>
      <dd className="text-sm text-foreground sm:text-end">{children}</dd>
    </div>
  );
}

function Section({
  title,
  testId,
  children,
}: {
  title: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    <Card data-testid={testId}>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/** Customer booking detail (all data comes from getCustomerBookingDetail, which enforces ownership). */
export function BookingDetail({ detail }: { detail: BookingDetailDto }) {
  const t = useTranslations('bookingHistory');
  const tb = useTranslations('booking');
  const format = useFormatter();
  const { booking: b } = detail;

  const dateTime = (iso: string) =>
    format.dateTime(new Date(iso), {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Kolkata',
    });

  function statusBadge(status: BookingDisplayStatus) {
    switch (status) {
      case 'ACCEPTED':
        return <Badge variant="success">{tb('statusAccepted')}</Badge>;
      case 'COMPLETED':
        return <Badge variant="success">{t('statusCompleted')}</Badge>;
      case 'IN_PROGRESS':
        return <Badge variant="gold">{t('statusInProgress')}</Badge>;
      case 'DECLINED':
        return <Badge variant="destructive">{tb('statusRejected')}</Badge>;
      case 'CANCELLED':
        return <Badge variant="outline">{tb('statusCancelled')}</Badge>;
      default:
        return <Badge variant="gold">{tb('statusRequested')}</Badge>;
    }
  }

  function bookingTypeLabel(type: BookingDetailDto['booking']['bookingType']): string {
    switch (type) {
      case 'HOURLY':
        return t('typeHourly');
      case 'HALF_DAY':
        return t('typeHalfDay');
      case 'FULL_DAY':
        return t('typeFullDay');
      default:
        return t('typeOutstation');
    }
  }

  function timelineLabel(code: BookingTimelineCode): string {
    switch (code) {
      case 'BOOKING_REQUESTED':
        return t('tlRequested');
      case 'BOOKING_ACCEPTED':
        return t('tlAccepted');
      case 'BOOKING_DECLINED':
        return t('tlDeclined');
      case 'BOOKING_CANCELLED':
        return t('tlCancelled');
      case 'PREPAYMENT_PAID':
        return t('tlPrepaymentPaid');
      case 'PREPAYMENT_REFUNDED':
        return t('tlPrepaymentRefunded');
      case 'TRIP_CREATED':
        return t('tlTripCreated');
      case 'TRIP_EN_ROUTE':
        return t('tlTripEnRoute');
      case 'TRIP_ARRIVED':
        return t('tlTripArrived');
      case 'TRIP_STARTED':
        return t('tlTripStarted');
      default:
        return t('tlTripCompleted');
    }
  }

  function paymentStatusLabel(status: NonNullable<BookingDetailDto['payment']>['status']): string {
    switch (status) {
      case 'CAPTURED':
        return t('payCaptured');
      case 'FAILED':
        return t('payFailed');
      case 'REFUNDED':
        return t('payRefunded');
      case 'PARTIALLY_REFUNDED':
        return t('payPartiallyRefunded');
      case 'REFUND_PENDING':
        return t('payRefundPending');
      default:
        return t('payPending');
    }
  }

  function prepayStatusLabel(
    status: NonNullable<BookingDetailDto['prepayment']>['status']
  ): string {
    switch (status) {
      case 'CAPTURED':
        return t('prepayPaid');
      case 'REFUND_PENDING':
        return t('prepayRefunding');
      case 'REFUNDED':
        return t('prepayRefunded');
      case 'EXPIRED':
        return t('prepayExpired');
      default:
        return t('prepayAwaiting');
    }
  }

  const methodLabel = (m: 'CASH' | 'ONLINE' | null) =>
    m === 'CASH' ? t('methodCash') : m === 'ONLINE' ? t('methodOnline') : t('methodNotSet');

  const { actions } = detail;

  return (
    <div className="space-y-6" data-testid="booking-detail">
      <div>
        <Link
          href="/customer/bookings"
          className="text-sm font-semibold text-primary underline-offset-2 hover:underline"
        >
          {t('backToBookings')}
        </Link>
      </div>

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold text-primary">{t('detailTitle')}</h1>
          <p
            className="font-mono text-sm tabular-nums text-muted-foreground"
            data-testid="detail-ref"
          >
            {tb('bookingRefLabel')}: {b.bookingRef}
          </p>
        </div>
        <span data-testid="detail-status">{statusBadge(b.displayStatus)}</span>
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title={t('driverTitle')} testId="detail-driver">
          <dl className="space-y-2">
            <Row label={t('driverName')}>{detail.driver.displayName}</Row>
            <Row label={t('driverExperience')}>
              {detail.driver.experienceYears !== null
                ? t('experienceYears', { count: detail.driver.experienceYears })
                : t('notAvailable')}
            </Row>
            <Row label={t('driverRating')}>
              {detail.driver.ratingAverage !== null ? (
                <span className="inline-flex items-center gap-1">
                  <Star className="h-4 w-4 text-accent" aria-hidden="true" />
                  <span className="tabular-nums">{detail.driver.ratingAverage.toFixed(1)}</span>
                  <span className="text-xs text-muted-foreground">
                    ({t('reviewCount', { count: detail.driver.reviewCount })})
                  </span>
                </span>
              ) : (
                t('noRatingsYet')
              )}
            </Row>
          </dl>
        </Section>

        <Section title={t('tripSummaryTitle')} testId="detail-trip-summary">
          <dl className="space-y-2">
            <Row label={t('pickup')}>
              {b.pickupAddressText}, {b.pickupCity}
            </Row>
            <Row label={t('schedule')}>
              {dateTime(b.scheduledStartAt)} – {dateTime(b.scheduledEndAt)}
            </Row>
            <Row label={t('duration')}>{t('hours', { count: b.durationHours })}</Row>
            <Row label={t('packageType')}>{bookingTypeLabel(b.bookingType)}</Row>
            {b.destinationText ? <Row label={t('destination')}>{b.destinationText}</Row> : null}
            <Row label={t('notes')}>{b.customerNotes ?? t('none')}</Row>
            {b.status === 'CANCELLED' && b.cancellationReason ? (
              <Row label={t('cancellationReason')}>{b.cancellationReason}</Row>
            ) : null}
            {b.status === 'REJECTED' && b.rejectionReason ? (
              <Row label={t('declineReason')}>{b.rejectionReason}</Row>
            ) : null}
          </dl>
        </Section>

        <Section title={t('vehicleTitle')} testId="detail-vehicle">
          {b.vehicleMakeModel ? (
            <dl className="space-y-2">
              <Row label={t('vehicleModel')}>{b.vehicleMakeModel}</Row>
              {b.vehicleRegistration ? (
                <Row label={t('vehicleRegistration')}>{b.vehicleRegistration}</Row>
              ) : null}
              {b.vehicleTransmission ? (
                <Row label={t('vehicleTransmission')}>
                  {b.vehicleTransmission === 'AUTOMATIC' ? t('automatic') : t('manual')}
                </Row>
              ) : null}
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">{t('noVehicle')}</p>
          )}
        </Section>

        <Section title={t('paymentTitle')} testId="detail-payment">
          <dl className="space-y-2">
            <Row label={t('preferredMethod')}>{methodLabel(b.preferredPaymentMethod)}</Row>
            {detail.fareEstimatePaise !== null ? (
              <Row label={detail.payment ? t('fareFinal') : t('fareEstimate')}>
                <span className="tabular-nums" data-testid="detail-fare">
                  {formatInrFromPaise(detail.fareEstimatePaise)}
                </span>
              </Row>
            ) : null}
            {detail.payment ? (
              <>
                <Row label={t('paymentStatus')}>
                  <span data-testid="detail-payment-status">
                    {paymentStatusLabel(detail.payment.status)} ·{' '}
                    {methodLabel(detail.payment.method)}
                  </span>
                </Row>
                <Row label={t('paymentAmount')}>
                  <span className="tabular-nums">
                    {formatInrFromPaise(detail.payment.amountPaise)}
                  </span>
                </Row>
              </>
            ) : (
              <Row label={t('paymentStatus')}>{t('noPaymentYet')}</Row>
            )}
            {detail.prepayment ? (
              <>
                <Row label={t('prepaymentStatus')}>
                  <span data-testid="detail-prepay-status">
                    {prepayStatusLabel(detail.prepayment.status)}
                  </span>
                </Row>
                <Row label={t('prepaymentAmount')}>
                  <span className="tabular-nums">
                    {formatInrFromPaise(detail.prepayment.amountPaise)}
                  </span>
                </Row>
              </>
            ) : null}
          </dl>
        </Section>
      </div>

      {detail.refunds.length > 0 ? (
        <Section title={t('refundTitle')} testId="detail-refunds">
          <RefundTracker refunds={detail.refunds} />
        </Section>
      ) : null}

      <Section title={t('timelineTitle')} testId="detail-timeline">
        <ol className="space-y-3" aria-label={t('timelineTitle')}>
          {detail.timeline.map((entry) => (
            <li key={entry.id} className="flex gap-3" data-testid={`timeline-${entry.code}`}>
              <span
                className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-primary"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">{timelineLabel(entry.code)}</p>
                <p className="text-xs text-muted-foreground">{dateTime(entry.at)}</p>
                {entry.reason ? (
                  <p className="text-xs text-muted-foreground break-words">{entry.reason}</p>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      </Section>

      {b.status === 'REQUESTED' ||
      b.status === 'ACCEPTED' ||
      (b.status === 'CANCELLED' && b.respondedAt) ? (
        <BookingChat bookingId={b.id} viewerRole="CUSTOMER" />
      ) : null}

      <div className="flex flex-wrap items-center gap-2" data-testid="detail-actions">
        {detail.trip ? (
          <Button asChild variant="outline" size="sm">
            <Link href={`/customer/trips/${detail.trip.id}`} data-testid="detail-trip-link">
              {t('viewTrip')}
            </Link>
          </Button>
        ) : null}
        {actions.canDispute && detail.trip ? (
          <Button asChild variant="outline" size="sm">
            <Link href={`/customer/trips/${detail.trip.id}`} data-testid="detail-dispute-link">
              {t('raiseDispute')}
            </Link>
          </Button>
        ) : null}
        {actions.canReview && detail.trip ? (
          <Button asChild variant="outline" size="sm">
            <Link href={`/customer/trips/${detail.trip.id}`} data-testid="detail-review-link">
              {t('leaveReview')}
            </Link>
          </Button>
        ) : null}
        <Button asChild variant="outline" size="sm">
          <Link href={`/customer/support/new?bookingId=${b.id}`} data-testid="detail-support-link">
            {t('contactSupport')}
          </Link>
        </Button>
      </div>

      <BookingPolicySection bookingId={b.id} />

      {actions.canReschedule ? <RescheduleControls bookingId={b.id} /> : null}
    </div>
  );
}
