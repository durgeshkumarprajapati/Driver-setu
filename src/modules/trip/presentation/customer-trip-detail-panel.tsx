'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, Loader2, MapPin, ShieldCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { TripDto } from '@/modules/trip/domain/trip-transition';
import { TripTimeline } from './trip-timeline';
import { CustomerTripPaymentAction } from '@/modules/payment/presentation/customer-trip-payment-action';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export function CustomerTripDetailPanel({ initialTrip }: { initialTrip: TripDto }) {
  const t = useTranslations('trip');
  const [trip, setTrip] = useState<TripDto>(initialTrip);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function refreshTrip() {
    const res = await fetch(`/api/customer/trips/${trip.id}`, { cache: 'no-store' });
    if (res.ok) {
      const data = (await res.json()) as { trip: TripDto };
      setTrip(data.trip);
    }
  }

  // While the trip is active, quietly pick up the driver's progress (PIN card disappears once started).
  useEffect(() => {
    if (trip.status === 'TRIP_COMPLETED') return;
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void refreshTrip();
    }, 10_000);
    return () => clearInterval(id);
    // refreshTrip only depends on trip.id
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.id, trip.status]);

  async function handleChangePin() {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/customer/trip-pin', {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = (await res.json().catch(() => null)) as {
        pin?: string;
        error?: { message?: string };
      } | null;
      if (!res.ok || !data?.pin) {
        setErrorMsg(data?.error?.message ?? t('errorGeneric'));
        return;
      }
      setTrip({ ...trip, tripPin: data.pin });
    } catch {
      setErrorMsg(t('errorGeneric'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link
          href="/customer/trips"
          className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
        >
          <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
          <span>{t('backToTrips')}</span>
        </Link>
        <Badge variant="gold" className="font-mono tabular-nums">
          ID: {trip.bookingRef}
        </Badge>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{trip.driverDisplayName}</CardTitle>
          <CardDescription className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>
              {trip.pickupAddressText}, {trip.pickupCity}
              {trip.destinationText ? ` → ${trip.destinationText}` : ''}
            </span>
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <TripTimeline currentStatus={trip.status} />

          {errorMsg ? (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive-container px-3 py-2 text-sm text-[#68000b]"
            >
              {errorMsg}
            </div>
          ) : null}

          {trip.tripPin ? (
            <div className="rounded-xl border border-accent bg-accent-container/40 p-5 space-y-4">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 font-heading font-semibold text-primary">
                    <KeyRound className="h-4 w-4" aria-hidden="true" />
                    <span>{t('tripPinTitle')}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">{t('tripPinHint')}</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={handleChangePin}
                  data-testid="change-trip-pin-btn"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                  <span>{t('changePin')}</span>
                </Button>
              </div>
              <div className="flex items-center gap-4 rounded-lg border border-border bg-surface-white px-4 py-3">
                <ShieldCheck className="h-5 w-5 text-success shrink-0" aria-hidden="true" />
                <div>
                  <p
                    className="font-mono text-2xl font-bold tracking-[0.25em] text-primary tabular-nums"
                    data-testid="customer-trip-pin"
                  >
                    {trip.tripPin}
                  </p>
                  <p className="text-[11px] text-muted-foreground">{t('tripPinSecurityNote')}</p>
                </div>
              </div>
            </div>
          ) : null}

          {trip.status === 'TRIP_IN_PROGRESS' ? (
            <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
              {t('tripInProgressCustomer')}
            </p>
          ) : null}

          {trip.status === 'TRIP_COMPLETED' ? <CustomerTripPaymentAction tripId={trip.id} /> : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 border-t border-border pt-4 text-xs">
            <div className="space-y-1">
              <p className="font-semibold text-primary">{t('timestampsTitle')}</p>
              <p>
                {t('enRouteAt')}: {trip.enRouteAt ? new Date(trip.enRouteAt).toLocaleString() : '—'}
              </p>
              <p>
                {t('arrivedAt')}: {trip.arrivedAt ? new Date(trip.arrivedAt).toLocaleString() : '—'}
              </p>
              <p>
                {t('startedAt')}: {trip.startedAt ? new Date(trip.startedAt).toLocaleString() : '—'}
              </p>
              <p>
                {t('completedAt')}:{' '}
                {trip.completedAt ? new Date(trip.completedAt).toLocaleString() : '—'}
              </p>
            </div>

            <div className="space-y-1">
              <p className="font-semibold text-primary">{t('eventsTitle')}</p>
              <ul className="space-y-1">
                {trip.events.map((ev) => (
                  <li key={ev.id} className="flex items-center justify-between gap-2">
                    <span className="font-mono">{ev.eventType}</span>
                    <Badge variant={ev.outcome === 'SUCCESS' ? 'success' : 'destructive'}>
                      {ev.outcome}
                    </Badge>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
