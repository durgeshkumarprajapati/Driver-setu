'use client';

import { useState, type ReactNode } from 'react';
import { Calendar, Clock, MapPin } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { CancelBookingDialog } from '@/modules/booking/presentation/cancel-booking-dialog';
import { PrepayNowButton } from '@/modules/payment/presentation/booking-prepay';
import { Link, useRouter } from '@/i18n/navigation';
import type { BookingHistoryItem } from '@/modules/booking/domain/booking-history';
import { EmptyState } from '@/components/common/empty-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export function CustomerBookingsPanel({
  initialBookings,
  filters,
  footer,
  hasActiveFilters = false,
}: {
  initialBookings: BookingHistoryItem[];
  /** Server-rendered filter bar, shown under the heading. */
  filters?: ReactNode;
  /** Server-rendered pagination, shown under the list. */
  footer?: ReactNode;
  hasActiveFilters?: boolean;
}) {
  const t = useTranslations('booking');
  const tHist = useTranslations('bookingHistory');
  const router = useRouter();
  const tDisc = useTranslations('discovery');

  const bookings = initialBookings;
  const [cancelTarget, setCancelTarget] = useState<BookingHistoryItem | null>(null);

  /** The list is server-rendered (filters + paging live in the URL): re-run it after a change. */
  function refresh() {
    router.refresh();
  }

  function statusBadge(status: BookingHistoryItem['displayStatus']) {
    if (status === 'ACCEPTED') return <Badge variant="success">{t('statusAccepted')}</Badge>;
    if (status === 'COMPLETED') return <Badge variant="success">{tHist('statusCompleted')}</Badge>;
    if (status === 'IN_PROGRESS') return <Badge variant="gold">{tHist('statusInProgress')}</Badge>;
    if (status === 'DECLINED') return <Badge variant="destructive">{t('statusRejected')}</Badge>;
    if (status === 'CANCELLED') return <Badge variant="outline">{t('statusCancelled')}</Badge>;
    return <Badge variant="gold">{t('statusRequested')}</Badge>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-heading text-xl font-semibold text-primary">{t('myBookingsTitle')}</h2>
        <p className="text-sm text-muted-foreground">{t('myBookingsDesc')}</p>
      </div>

      {filters}

      {bookings.length === 0 ? (
        <EmptyState
          title={hasActiveFilters ? tHist('noResultsTitle') : t('noBookingsTitle')}
          description={hasActiveFilters ? tHist('noResultsDesc') : t('noBookingsDesc')}
          action={
            hasActiveFilters ? (
              <Button asChild variant="outline">
                <Link href="/customer/bookings">{tHist('clearFilters')}</Link>
              </Button>
            ) : (
              <Button asChild>
                <Link href="/drivers">{tDisc('navFindDrivers')}</Link>
              </Button>
            )
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {bookings.map((b) => (
            <Card key={b.id} data-testid={`booking-card-${b.bookingRef}`}>
              <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
                <div>
                  <CardTitle className="text-base">{b.driverDisplayName}</CardTitle>
                  <CardDescription className="font-mono text-xs tabular-nums mt-1">
                    {t('bookingRefLabel')}: {b.bookingRef} · {b.bookingType}
                  </CardDescription>
                </div>
                {statusBadge(b.displayStatus)}
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="flex items-center gap-2 text-muted-foreground">
                  <MapPin className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>
                    {b.pickupAddressText}, {b.pickupCity}
                  </span>
                </div>
                {b.vehicleMakeModel ? (
                  <p className="text-xs text-muted-foreground">
                    {t('vehicleLabel')}:{' '}
                    <span className="font-semibold text-primary">
                      {b.vehicleMakeModel}
                      {b.vehicleRegistration ? ` · ${b.vehicleRegistration}` : ''}
                    </span>
                  </p>
                ) : null}
                {b.prepay !== 'NONE' ? (
                  <div
                    className="flex flex-wrap items-center gap-2"
                    data-testid="booking-prepay-state"
                  >
                    <Badge
                      variant={
                        b.prepay === 'PAID' || b.prepay === 'REFUNDED'
                          ? 'success'
                          : b.prepay === 'REFUNDING'
                            ? 'outline'
                            : 'gold'
                      }
                    >
                      {b.prepay === 'PAID'
                        ? t('paidBadge')
                        : b.prepay === 'REFUNDING'
                          ? t('refundingBadge')
                          : b.prepay === 'REFUNDED'
                            ? t('refundedBadge')
                            : t('awaitingPaymentBadge')}
                    </Badge>
                    {b.prepay === 'AWAITING_PAYMENT' && b.status === 'REQUESTED' ? (
                      <PrepayNowButton bookingId={b.id} size="sm" onPaid={() => refresh()} />
                    ) : null}
                  </div>
                ) : null}
                <div className="flex items-center gap-4 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                    {new Date(b.scheduledStartAt).toLocaleString()}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    {b.durationHours}h
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <Button asChild variant="outline" size="sm">
                    <Link
                      href={`/customer/bookings/${b.id}`}
                      data-testid={`booking-detail-link-${b.bookingRef}`}
                    >
                      {tHist('viewDetails')}
                    </Link>
                  </Button>
                  {b.displayStatus === 'REQUESTED' || b.displayStatus === 'ACCEPTED' ? (
                    <Button variant="outline" size="sm" onClick={() => setCancelTarget(b)}>
                      {t('cancelBooking')}
                    </Button>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {footer}

      <CancelBookingDialog
        bookingId={cancelTarget?.id ?? null}
        onClose={() => setCancelTarget(null)}
        onCancelled={() => {
          refresh();
          setCancelTarget(null);
        }}
      />
    </div>
  );
}
