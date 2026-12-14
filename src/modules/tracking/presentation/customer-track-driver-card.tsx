'use client';

import { useEffect, useMemo, useState } from 'react';
import { Navigation } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { TileMap, type TileMapMarker } from '@/components/map';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { TrackingDto } from '@/modules/tracking/validation/tracking-schema';

const BASE_DELAY_MS = 8000;
const MAX_DELAY_MS = 60_000;

/** Customer-side live map + approximate ETA. Polls every 8 s with backoff; paused while the tab is hidden. */
export function CustomerTrackDriverCard({ tripId }: { tripId: string }) {
  const t = useTranslations('tracking');
  const format = useFormatter();
  const [data, setData] = useState<TrackingDto | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = BASE_DELAY_MS;

    async function tick() {
      if (cancelled) return;
      if (document.visibilityState !== 'visible') return; // resumed by visibilitychange
      try {
        const res = await fetch(`/api/customer/trips/${tripId}/tracking`, { cache: 'no-store' });
        if (!res.ok) throw new Error(String(res.status));
        const json = (await res.json()) as { tracking: TrackingDto };
        if (cancelled) return;
        setData(json.tracking);
        setFailed(false);
        delay = BASE_DELAY_MS;
      } catch {
        if (cancelled) return;
        setFailed(true);
        delay = Math.min(delay * 2, MAX_DELAY_MS);
      }
      if (!cancelled) timer = setTimeout(() => void tick(), delay);
    }

    function onVisibility() {
      if (document.visibilityState === 'visible') {
        if (timer) clearTimeout(timer);
        delay = BASE_DELAY_MS;
        void tick();
      } else if (timer) {
        clearTimeout(timer);
        timer = undefined;
      }
    }

    document.addEventListener('visibilitychange', onVisibility);
    void tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [tripId]);

  const markers = useMemo<TileMapMarker[]>(() => {
    const m: TileMapMarker[] = [];
    if (data?.pickup) {
      m.push({ id: 'pickup', kind: 'pickup', ...data.pickup, label: t('pickupMarker') });
    }
    if (data?.driver) {
      m.push({
        id: 'driver',
        kind: 'driver',
        lat: data.driver.lat,
        lng: data.driver.lng,
        label: t('driverMarker'),
      });
    }
    return m;
  }, [data, t]);

  const showMap = Boolean(data?.active && (data.driver || data.pickup));

  return (
    <Card data-testid="track-driver-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Navigation className="h-5 w-5 text-primary" aria-hidden="true" />
          <span>{t('trackTitle')}</span>
        </CardTitle>
        <CardDescription>{t('trackDesc')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {showMap ? (
          <TileMap
            markers={markers}
            labels={{ map: t('mapLabel'), zoomIn: t('zoomIn'), zoomOut: t('zoomOut') }}
          />
        ) : null}

        {data && !data.active ? (
          <p className="text-sm text-muted-foreground" data-testid="track-inactive">
            {t('trackInactive')}
          </p>
        ) : null}

        {data?.active && !data.driver ? (
          <p className="text-sm text-muted-foreground" data-testid="track-waiting">
            {t('trackWaiting')}
          </p>
        ) : null}

        {data?.active && data.driver ? (
          <div className="space-y-1">
            {data.eta ? (
              <>
                <p className="text-base font-semibold text-primary" data-testid="track-eta">
                  {t('trackEta', { minutes: data.eta.minutes })}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t('trackEtaDistance', { km: data.eta.distanceKm.toFixed(1) })}
                </p>
              </>
            ) : (
              <div data-testid="track-not-pinned">
                <p className="text-sm font-semibold">{t('trackNotPinned')}</p>
                <p className="text-xs text-muted-foreground">{t('trackNotPinnedHint')}</p>
              </div>
            )}
            <p className="text-xs text-muted-foreground" data-testid="track-updated">
              {t('trackLastUpdated', {
                time: format.dateTime(new Date(data.driver.updatedAt), {
                  hour: 'numeric',
                  minute: '2-digit',
                  second: '2-digit',
                }),
              })}
            </p>
            {data.driver.stale ? (
              <p
                role="alert"
                className="rounded-lg border border-warning/40 bg-warning-container/40 px-3 py-2 text-sm"
                data-testid="track-stale"
              >
                {t('trackStale')}
              </p>
            ) : null}
          </div>
        ) : null}

        {failed ? (
          <p role="status" className="text-xs text-muted-foreground">
            {t('trackError')}
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">{t('trackPrivacy')}</p>
      </CardContent>
    </Card>
  );
}
