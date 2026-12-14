'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Loader2, MapPin, Navigation } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { TripDto } from '@/modules/trip/domain/trip-transition';
import { Badge } from '@/components/ui/badge';
import { OtpBoxInput } from '@/components/common/otp-box-input';
import { cn } from '@/shared/utils/cn';

function formatElapsed(totalSeconds: number): string {
  const s = Math.max(0, totalSeconds);
  const h = String(Math.floor(s / 3600)).padStart(2, '0');
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const sec = String(s % 60).padStart(2, '0');
  return `${h}:${m}:${sec}`;
}

/**
 * Stitch "Active Trip & OTP" body. All state transitions go through the existing server APIs;
 * OTPs are typed by the driver and verified server-side only (never stored client-side).
 * No customer phone, vehicle, rating or live map is shown because none of those exist here.
 */
export function DriverTripDetailPanel({ initialTrip }: { initialTrip: TripDto }) {
  const t = useTranslations('trip');
  const tDash = useTranslations('driverDash');
  const tBooking = useTranslations('booking');
  const tEarn = useTranslations('earnings');
  const locale = useLocale();

  const [trip, setTrip] = useState<TripDto>(initialTrip);
  const [otpInput, setOtpInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showEndOtp, setShowEndOtp] = useState(false);
  const [elapsed, setElapsed] = useState<number | null>(null);

  // Live elapsed time from the real start timestamp (computed after mount: no hydration mismatch)
  useEffect(() => {
    if (trip.status !== 'TRIP_IN_PROGRESS' || !trip.startedAt) return;
    const started = new Date(trip.startedAt).getTime();
    const tick = () => setElapsed(Math.floor((Date.now() - started) / 1000));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [trip.status, trip.startedAt]);

  async function postTransition(path: string, body?: Record<string, unknown>) {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(path, {
        method: 'POST',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = (await res.json().catch(() => null)) as {
        trip?: TripDto;
        error?: { message?: string };
      } | null;
      if (!res.ok || !data?.trip) {
        setErrorMsg(data?.error?.message ?? t('errorGeneric'));
        return;
      }
      setTrip(data.trip);
      setOtpInput('');
      if (data.trip.status === 'TRIP_COMPLETED') setShowEndOtp(false);
    } catch {
      setErrorMsg(t('errorGeneric'));
    } finally {
      setBusy(false);
    }
  }

  function handleOtpSubmit(e: FormEvent, kind: 'start-otp' | 'end-otp') {
    e.preventDefault();
    void postTransition(`/api/trips/${trip.id}/${kind}/verify`, { code: otpInput });
  }

  const stage: 1 | 2 | 3 =
    trip.status === 'TRIP_COMPLETED'
      ? 3
      : trip.status === 'TRIP_IN_PROGRESS'
        ? showEndOtp
          ? 3
          : 2
        : 1;
  const stageLabels = [tDash('stage1'), tDash('stage2'), tDash('stage3')];

  const packageName: Record<string, string> = {
    HOURLY: tBooking('typeHourly'),
    HALF_DAY: tBooking('typeHalfDay'),
    FULL_DAY: tBooking('typeFullDay'),
    OUTSTATION: tBooking('typeOutstation'),
  };
  const mapQuery = encodeURIComponent(`${trip.pickupAddressText}, ${trip.pickupCity}`);

  const navyCard = 'rounded-2xl bg-primary text-primary-foreground p-6 flex flex-col gap-4';
  const goldButton =
    'w-full min-h-12 rounded-lg bg-accent px-4 py-3.5 text-sm font-semibold text-primary hover:opacity-90 disabled:opacity-60 inline-flex items-center justify-center gap-2';

  return (
    <div className="flex flex-col gap-4">
      <ol
        aria-label={tDash('stagesAria')}
        className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-surface-white p-1"
      >
        {stageLabels.map((label, i) => (
          <li
            key={label}
            aria-current={stage === i + 1 ? 'step' : undefined}
            className={cn(
              'rounded-lg px-2 py-2 text-center text-xs font-medium',
              stage === i + 1 ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
            )}
          >
            {label}
          </li>
        ))}
      </ol>

      <section className="rounded-xl border border-border bg-surface-white p-4 flex flex-col gap-3">
        <div className="min-w-0">
          <span className="text-xs text-muted-foreground">{tDash('customerLabel')}</span>
          <h1 className="font-heading text-lg font-bold text-primary break-words">
            {trip.customerName}
          </h1>
        </div>
        <div className="rounded-lg border border-border bg-background p-3 flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-primary break-words">
            {packageName[trip.bookingType] ?? trip.bookingType}
          </span>
          <span className="rounded-full bg-accent/25 px-2.5 py-1 text-xs font-medium text-primary whitespace-nowrap">
            {tDash('hoursShort', { count: trip.durationHours })}
          </span>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface-white p-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{tDash('pickupAddress')}</p>
          <p className="text-sm font-semibold text-primary break-words">
            {trip.pickupAddressText}, {trip.pickupCity}
          </p>
          {trip.destinationText ? (
            <p className="mt-1 text-sm text-muted-foreground break-words">
              {tDash('destinationLine', { place: trip.destinationText })}
            </p>
          ) : null}
        </div>
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${mapQuery}`}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-primary"
        >
          <Navigation className="h-4 w-4" aria-hidden="true" />
          <span>{tDash('mapButton')}</span>
        </a>
      </section>

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-[#68000b]"
        >
          {errorMsg}
        </div>
      ) : null}

      {trip.status === 'ACCEPTED_PENDING_START' ? (
        <section className={navyCard}>
          <p className="text-sm text-primary-foreground/80">{tDash('headToPickup')}</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => postTransition(`/api/driver/trips/${trip.id}/en-route`)}
            data-testid="mark-en-route-btn"
            className={goldButton}
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Navigation className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{t('markEnRoute')}</span>
          </button>
        </section>
      ) : null}

      {trip.status === 'DRIVER_EN_ROUTE' ? (
        <section className={navyCard}>
          <p className="text-sm text-primary-foreground/80">{tDash('atPickup')}</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => postTransition(`/api/driver/trips/${trip.id}/arrived`)}
            data-testid="mark-arrived-btn"
            className={goldButton}
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <MapPin className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{t('markArrived')}</span>
          </button>
        </section>
      ) : null}

      {trip.status === 'DRIVER_ARRIVED' ? (
        <form onSubmit={(e) => handleOtpSubmit(e, 'start-otp')} className={navyCard}>
          <div>
            <h2 className="font-heading text-lg font-bold">{t('startOtpTitle')}</h2>
            <p className="text-sm text-primary-foreground/80">{t('startOtpDriverHint')}</p>
          </div>
          <OtpBoxInput
            value={otpInput}
            onChange={setOtpInput}
            label={t('otpPlaceholder')}
            testId="driver-start-otp-input"
          />
          <button
            type="submit"
            disabled={busy || otpInput.length !== 4}
            data-testid="verify-start-otp-btn"
            className={goldButton}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            <span>{t('verifyStartOtp')}</span>
          </button>
        </form>
      ) : null}

      {trip.status === 'TRIP_IN_PROGRESS' && !showEndOtp ? (
        <section className="rounded-2xl border-2 border-success bg-surface-white p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="rounded-full bg-[#bfffd9] px-2.5 py-1 text-xs font-medium text-[#003822]">
              {t('statusInProgress')}
            </span>
            <span
              className="font-mono text-2xl font-semibold text-primary tabular-nums"
              aria-live="off"
            >
              {elapsed === null ? '--:--:--' : formatElapsed(elapsed)}
            </span>
          </div>
          <p className="text-sm text-muted-foreground">{tDash('driveSafely')}</p>
          <button
            type="button"
            onClick={() => setShowEndOtp(true)}
            className="w-full min-h-12 rounded-lg bg-primary px-4 py-3.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
          >
            {tDash('completeTrip')}
          </button>
        </section>
      ) : null}

      {trip.status === 'TRIP_IN_PROGRESS' && showEndOtp ? (
        <form onSubmit={(e) => handleOtpSubmit(e, 'end-otp')} className={navyCard}>
          <div>
            <h2 className="font-heading text-lg font-bold">{t('endOtpTitle')}</h2>
            <p className="text-sm text-primary-foreground/80">{t('endOtpDriverHint')}</p>
          </div>
          <OtpBoxInput
            value={otpInput}
            onChange={setOtpInput}
            label={t('otpPlaceholder')}
            testId="driver-end-otp-input"
          />
          <button
            type="submit"
            disabled={busy || otpInput.length !== 4}
            data-testid="verify-end-otp-btn"
            className={goldButton}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            <span>{t('verifyEndOtp')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowEndOtp(false);
              setOtpInput('');
            }}
            className="text-sm text-primary-foreground/80 underline"
          >
            {tDash('backToTrip')}
          </button>
        </form>
      ) : null}

      {trip.status === 'TRIP_COMPLETED' ? (
        <section className="rounded-2xl border-2 border-success bg-surface-white p-6 flex flex-col gap-3">
          <span className="self-start rounded-full bg-[#bfffd9] px-2.5 py-1 text-xs font-medium text-[#003822]">
            {t('statusCompleted')}
          </span>
          <p className="text-sm text-muted-foreground">{tDash('tripCompletedDesc')}</p>
          <Link
            href="/driver/earnings"
            className="text-sm font-semibold text-primary hover:underline"
          >
            {tEarn('navEarnings')}
          </Link>
        </section>
      ) : null}

      <details className="rounded-xl border border-border bg-surface-white p-4 text-xs">
        <summary className="cursor-pointer font-semibold text-primary">{t('eventsTitle')}</summary>
        <ul className="mt-3 space-y-1">
          {trip.events.map((ev) => (
            <li key={ev.id} className="flex items-center justify-between gap-2">
              <span className="font-mono break-all">{ev.eventType}</span>
              <Badge variant={ev.outcome === 'SUCCESS' ? 'success' : 'destructive'}>
                {ev.outcome}
              </Badge>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-muted-foreground tabular-nums">
          {new Intl.DateTimeFormat(locale, {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: 'Asia/Kolkata',
          }).format(new Date(trip.scheduledStartAt))}
        </p>
      </details>
    </div>
  );
}
