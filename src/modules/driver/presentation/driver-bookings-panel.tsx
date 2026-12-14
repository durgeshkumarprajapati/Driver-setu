'use client';

import { useState } from 'react';
import { ChevronRight, CircleDot, MapPin } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import type { BookingDto } from '@/modules/booking/domain/booking-rules';
import { BookingChatCollapsible } from '@/modules/chat/presentation/booking-chat-collapsible';
import { DriverBookingActions } from '@/modules/booking/presentation/driver-booking-actions';
import { DriverRescheduleRequests } from '@/modules/booking/presentation/driver-reschedule-requests';
import type { TripDto } from '@/modules/trip/domain/trip-transition';
import { EmptyState } from '@/components/common/empty-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const ACTIVE_TRIP = [
  'ACCEPTED_PENDING_START',
  'DRIVER_EN_ROUTE',
  'DRIVER_ARRIVED',
  'TRIP_IN_PROGRESS',
];

interface DriverBookingsPanelProps {
  initialBookings: BookingDto[];
  trips: TripDto[];
}

/**
 * Stitch driver dashboard body: "New booking request" cards (Reject / Accept with confirmation),
 * "Upcoming trip" rows, and a collapsed history. Everything shown comes from real bookings/trips:
 * no payout estimate, expiry timer, distance or vehicle is displayed because none is stored.
 */
export function DriverBookingsPanel({ initialBookings, trips }: DriverBookingsPanelProps) {
  const t = useTranslations('booking');
  const tDash = useTranslations('driverDash');
  const tCommon = useTranslations('common');
  const tTrip = useTranslations('trip');
  const locale = useLocale();
  const router = useRouter();

  const [bookings, setBookings] = useState<BookingDto[]>(initialBookings);
  const [target, setTarget] = useState<{ booking: BookingDto; action: 'accept' | 'reject' } | null>(
    null
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fixed timezone so server-rendered and client-rendered text are identical (no hydration mismatch)
  const when = (iso: string) =>
    new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'Asia/Kolkata',
    }).format(new Date(iso));

  const packageLabel = (b: { bookingType: string; durationHours: number }) => {
    const names: Record<string, string> = {
      HOURLY: t('typeHourly'),
      HALF_DAY: t('typeHalfDay'),
      FULL_DAY: t('typeFullDay'),
      OUTSTATION: t('typeOutstation'),
    };
    return `${names[b.bookingType] ?? b.bookingType} · ${tDash('hoursShort', { count: b.durationHours })}`;
  };

  async function refresh() {
    const res = await fetch('/api/driver/bookings', { cache: 'no-store' });
    if (res.ok) {
      const data = (await res.json()) as { bookings: BookingDto[] };
      setBookings(data.bookings);
    }
    router.refresh(); // re-load trips (an accepted booking creates one)
  }

  async function confirm() {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      const res =
        target.action === 'accept'
          ? await fetch(`/api/driver/bookings/${target.booking.id}/accept`, { method: 'POST' })
          : await fetch(`/api/driver/bookings/${target.booking.id}/reject`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({}),
            });
      if (res.ok) {
        setTarget(null);
        await refresh();
      } else {
        const data = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(data?.error?.message ?? t('errorGeneric'));
      }
    } catch {
      setError(t('errorGeneric'));
    } finally {
      setBusy(false);
    }
  }

  const requests = bookings.filter((b) => b.status === 'REQUESTED');
  const upcoming = trips
    .filter((tr) => ACTIVE_TRIP.includes(tr.status))
    .sort((a, b) => a.scheduledStartAt.localeCompare(b.scheduledStartAt));
  const pastBookings = bookings.filter((b) => b.status === 'REJECTED' || b.status === 'CANCELLED');
  const completedTrips = trips.filter((tr) => tr.status === 'TRIP_COMPLETED');

  return (
    <>
      <DriverRescheduleRequests />
      <section aria-label={tDash('newRequest')} className="flex flex-col gap-2">
        <h2 className="font-heading text-lg font-bold text-primary">{tDash('newRequest')}</h2>

        {requests.length === 0 ? (
          <EmptyState title={t('noRequestsTitle')} description={t('noRequestsDesc')} />
        ) : (
          requests.map((b) => (
            <article
              key={b.id}
              data-testid={`driver-booking-${b.bookingRef}`}
              className="rounded-2xl border-2 border-accent bg-surface-white p-4 flex flex-col gap-4 shadow-sm"
            >
              <div className="space-y-1 min-w-0">
                <span className="inline-flex items-center rounded-full bg-primary-container px-2.5 py-1 text-xs font-medium text-primary">
                  {packageLabel(b)}
                </span>
                <h3 className="font-heading text-lg font-bold text-primary break-words">
                  {b.customerName}
                </h3>
                <p className="font-mono text-xs text-muted-foreground tabular-nums">
                  {b.bookingRef}
                </p>
              </div>

              <div className="rounded-lg border border-border bg-background p-3 space-y-2">
                <div className="flex items-start gap-2">
                  <CircleDot className="h-4 w-4 text-success shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">
                      {tDash('pickupAt', { when: when(b.scheduledStartAt) })}
                    </p>
                    <p className="text-sm font-semibold text-primary break-words">
                      {b.pickupAddressText}, {b.pickupCity}
                    </p>
                  </div>
                </div>
                {b.destinationText ? (
                  <div className="flex items-start gap-2">
                    <MapPin className="h-4 w-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">{tDash('destination')}</p>
                      <p className="text-sm font-semibold text-primary break-words">
                        {b.destinationText}
                      </p>
                    </div>
                  </div>
                ) : null}
                {b.vehicleMakeModel ? (
                  <p className="border-t border-border pt-2 text-sm text-muted-foreground break-words">
                    {t('vehicleLabel')}:{' '}
                    <span className="font-semibold text-primary">
                      {b.vehicleMakeModel}
                      {b.vehicleRegistration ? ` · ${b.vehicleRegistration}` : ''}
                    </span>
                  </p>
                ) : null}
                {b.prepay === 'PAID' ? (
                  <p
                    className="text-sm font-semibold text-success"
                    data-testid="driver-prepaid-note"
                  >
                    {t('paidBadge')}
                  </p>
                ) : null}
                {b.preferredPaymentMethod && b.prepay !== 'PAID' ? (
                  <p className="text-sm text-muted-foreground">
                    {t('preferredPayment')}:{' '}
                    <span className="font-semibold text-primary">
                      {b.preferredPaymentMethod === 'CASH'
                        ? t('payCashShort')
                        : t('payOnlineShort')}
                    </span>
                  </p>
                ) : null}
                {b.customerNotes ? (
                  <p className="border-t border-border pt-2 text-sm text-muted-foreground break-words">
                    {tDash('noteLabel', { note: b.customerNotes })}
                  </p>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setTarget({ booking: b, action: 'reject' })}
                  className="min-h-11 rounded-lg bg-destructive/10 px-4 py-3 text-sm font-semibold text-destructive hover:opacity-90 disabled:opacity-50"
                >
                  {tDash('reject')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setTarget({ booking: b, action: 'accept' })}
                  className="min-h-11 rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                  {t('acceptRequest')}
                </button>
              </div>
            </article>
          ))
        )}
      </section>

      <section aria-label={tDash('upcomingTitle')} className="flex flex-col gap-2">
        <h2 className="font-heading text-lg font-bold text-primary">{tDash('upcomingTitle')}</h2>
        {upcoming.length === 0 ? (
          <p className="rounded-xl border border-border bg-surface-white p-4 text-sm text-muted-foreground">
            {tDash('noUpcoming')}
          </p>
        ) : (
          upcoming.map((tr) => (
            <div key={tr.id} className="flex flex-col gap-2">
              <Link
                href={`/driver/trips/${tr.id}`}
                className="rounded-xl border border-border bg-surface-white p-4 flex items-center justify-between gap-3 hover:border-primary"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-primary break-words">
                    {packageLabel(tr)} · {tr.customerName}
                  </p>
                  <p className="text-sm text-muted-foreground tabular-nums break-words">
                    {when(tr.scheduledStartAt)} · {tr.pickupCity}
                  </p>
                </div>
                <ChevronRight
                  className="h-5 w-5 text-primary shrink-0 rtl:rotate-180"
                  aria-hidden="true"
                />
              </Link>
              <BookingChatCollapsible bookingId={tr.bookingId} />
              {tr.status !== 'TRIP_IN_PROGRESS' ? (
                <DriverBookingActions bookingId={tr.bookingId} onChanged={() => void refresh()} />
              ) : null}
            </div>
          ))
        )}
      </section>

      {pastBookings.length > 0 || completedTrips.length > 0 ? (
        <details className="rounded-xl border border-border bg-surface-white p-4">
          <summary className="cursor-pointer text-sm font-semibold text-primary">
            {tDash('historyTitle')}
          </summary>
          <ul className="mt-3 space-y-2">
            {completedTrips.map((tr) => (
              <li key={tr.id} className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 break-words">
                  <span className="font-mono text-xs tabular-nums">{tr.bookingRef}</span> ·{' '}
                  {tr.customerName}
                </span>
                <Link
                  href={`/driver/trips/${tr.id}`}
                  className="shrink-0 font-semibold text-primary hover:underline"
                >
                  {tTrip('viewTrip')}
                </Link>
              </li>
            ))}
            {pastBookings.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 break-words">
                  <span className="font-mono text-xs tabular-nums">{b.bookingRef}</span> ·{' '}
                  {b.customerName}
                </span>
                <Badge variant="outline">{b.status}</Badge>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <Dialog
        open={Boolean(target)}
        onOpenChange={(open) => {
          if (!open) {
            setTarget(null);
            setError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {target?.action === 'reject' ? tDash('confirmRejectTitle') : t('confirmAcceptTitle')}
            </DialogTitle>
            <DialogDescription>
              {target?.action === 'reject' ? tDash('confirmRejectDesc') : t('confirmAcceptDesc')}
            </DialogDescription>
          </DialogHeader>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-2 pt-2">
            <Button variant="outline" onClick={() => setTarget(null)} disabled={busy}>
              {tCommon('cancel')}
            </Button>
            <Button onClick={confirm} disabled={busy}>
              {target?.action === 'reject' ? tDash('confirm') : t('confirmAcceptButton')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
