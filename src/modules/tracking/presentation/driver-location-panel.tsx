'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { MapPin } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { isTrackableTripStatus } from '@/modules/tracking/domain/eta';

type ShareState = 'waiting' | 'sharing' | 'denied' | 'unsupported' | 'error' | 'outOfArea';

const noopSubscribe = () => () => {};
const SEND_EVERY_MS = 5000;
const STATUS_POLL_MS = 15_000;

/** Driver-side panel: shares GPS while the trip is en route, arrived or in progress. */
export function DriverLocationPanel({
  tripId,
  initialStatus,
}: {
  tripId: string;
  initialStatus: string;
}) {
  const t = useTranslations('tracking');
  const format = useFormatter();
  const [status, setStatus] = useState(initialStatus);
  const [paused, setPaused] = useState(false);
  const [state, setState] = useState<ShareState>('waiting');
  const [lastSent, setLastSent] = useState<Date | null>(null);
  const latest = useRef<GeolocationPosition | null>(null);
  const lastPostAt = useRef(0);

  const supported = useSyncExternalStore(
    noopSubscribe,
    () => typeof navigator !== 'undefined' && 'geolocation' in navigator,
    () => true
  );
  const active = isTrackableTripStatus(status);
  const running = active && !paused && supported;

  // Keep the trip status fresh so sharing stops when the trip ends (and starts when it begins).
  useEffect(() => {
    if (status === 'TRIP_COMPLETED') return;
    let cancelled = false;
    async function poll() {
      try {
        const res = await fetch(`/api/driver/trips/${tripId}`, { cache: 'no-store' });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { trip?: { status?: string } };
        if (data.trip?.status && !cancelled) setStatus(data.trip.status);
      } catch {
        /* offline: try again next tick */
      }
    }
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void poll();
    }, STATUS_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [tripId, status]);

  const send = useCallback(async () => {
    const pos = latest.current;
    if (!pos) return;
    const now = Date.now();
    if (now - lastPostAt.current < 3000) return;
    lastPostAt.current = now;
    const { latitude, longitude, accuracy, heading, speed } = pos.coords;
    const body: Record<string, number> = { lat: latitude, lng: longitude };
    if (Number.isFinite(accuracy) && accuracy >= 0) body.accuracyM = accuracy;
    if (heading !== null && Number.isFinite(heading) && heading >= 0 && heading <= 360) {
      body.headingDeg = heading;
    }
    if (speed !== null && Number.isFinite(speed) && speed >= 0 && speed <= 100)
      body.speedMps = speed;
    try {
      const res = await fetch(`/api/driver/trips/${tripId}/location`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        setState('sharing');
        setLastSent(new Date());
      } else if (res.status === 409) {
        setStatus('ACCEPTED_PENDING_START'); // trip no longer active: stop sharing
      } else if (res.status === 422) {
        setState('outOfArea');
      } else if (res.status !== 429) {
        setState('error');
      }
    } catch {
      setState('error');
    }
  }, [tripId]);

  useEffect(() => {
    if (!running) return;
    let first = true;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        latest.current = pos;
        if (first) {
          first = false;
          void send();
        }
      },
      (err) => {
        setState(err.code === err.PERMISSION_DENIED ? 'denied' : 'error');
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20_000 }
    );
    // Re-send on a timer so a stationary driver's position stays fresh.
    const timer = setInterval(() => void send(), SEND_EVERY_MS);
    return () => {
      navigator.geolocation.clearWatch(watchId);
      clearInterval(timer);
      latest.current = null;
      setState('waiting');
    };
  }, [running, send]);

  if (status === 'TRIP_COMPLETED') return null;

  let message: string;
  if (!active) message = t('shareStatusStopped');
  else if (!supported) message = t('shareStatusUnsupported');
  else if (paused) message = t('shareStatusPaused');
  else
    message = {
      waiting: t('shareStatusWaiting'),
      sharing: t('shareStatusSharing'),
      denied: t('shareStatusDenied'),
      unsupported: t('shareStatusUnsupported'),
      error: t('shareStatusError'),
      outOfArea: t('shareStatusOutOfArea'),
    }[state];

  return (
    <Card data-testid="driver-location-panel">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MapPin className="h-5 w-5 text-primary" aria-hidden="true" />
          <span>{t('shareTitle')}</span>
        </CardTitle>
        <CardDescription>{t('shareDesc')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <p
          role="status"
          aria-live="polite"
          className="text-sm font-medium"
          data-testid="driver-location-status"
          data-state={!active ? 'stopped' : !supported ? 'unsupported' : paused ? 'paused' : state}
        >
          {message}
        </p>
        {lastSent && running ? (
          <p className="text-xs text-muted-foreground">
            {t('shareLastSent', {
              time: format.dateTime(lastSent, {
                hour: 'numeric',
                minute: '2-digit',
                second: '2-digit',
              }),
            })}
          </p>
        ) : null}
        {active ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setPaused((p) => !p)}
            aria-pressed={paused}
            data-testid="driver-location-toggle"
          >
            {paused ? t('shareToggleOn') : t('shareToggleOff')}
          </Button>
        ) : null}
        <p className="text-xs text-muted-foreground">{t('sharePrivacy')}</p>
        <p className="text-xs text-muted-foreground">{t('shareHttps')}</p>
      </CardContent>
    </Card>
  );
}
