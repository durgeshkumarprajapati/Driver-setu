'use client';

import { useMemo, useState } from 'react';
import { Loader2, LocateFixed, MapPinOff } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { TileMap, type TileMapMarker } from '@/components/map';
import { Button } from '@/components/ui/button';
import { isInJabalpur } from '@/modules/tracking/domain/geo';

export interface PickupPin {
  lat: number;
  lng: number;
}

/** Optional pickup pin for the booking form: tap the map or use the device location. */
export function PickupPinPicker({
  value,
  onChange,
}: {
  value: PickupPin | null;
  onChange: (pin: PickupPin | null) => void;
}) {
  const t = useTranslations('tracking');
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const markers = useMemo<TileMapMarker[]>(
    () =>
      value
        ? [
            {
              id: 'pickup',
              kind: 'pickup',
              lat: value.lat,
              lng: value.lng,
              label: t('pickupMarker'),
            },
          ]
        : [],
    [value, t]
  );

  function accept(lat: number, lng: number) {
    if (!isInJabalpur(lat, lng)) {
      setMessage(t('geoOutsideArea'));
      return;
    }
    setMessage(null);
    onChange({ lat, lng });
  }

  function useMyLocation() {
    setMessage(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setMessage(t('geoUnsupported'));
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        accept(pos.coords.latitude, pos.coords.longitude);
      },
      (err) => {
        setLocating(false);
        setMessage(err.code === err.PERMISSION_DENIED ? t('geoDenied') : t('geoUnavailable'));
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 }
    );
  }

  return (
    <fieldset
      className="space-y-3 rounded-xl border border-border p-4"
      data-testid="pickup-pin-picker"
    >
      <legend className="px-1 text-sm font-semibold text-primary">{t('pinTitle')}</legend>
      <p className="text-xs text-muted-foreground">{t('pinHint')}</p>
      <TileMap
        markers={markers}
        height={220}
        onPick={accept}
        labels={{
          map: t('mapLabel'),
          zoomIn: t('zoomIn'),
          zoomOut: t('zoomOut'),
          pickHint: t('mapPickHint'),
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={useMyLocation}
          disabled={locating}
        >
          {locating ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <LocateFixed className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{locating ? t('locating') : t('useMyLocation')}</span>
        </Button>
        {value ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => onChange(null)}>
            <MapPinOff className="h-4 w-4" aria-hidden="true" />
            <span>{t('pinClear')}</span>
          </Button>
        ) : null}
        <span className="text-xs text-muted-foreground" data-testid="pickup-pin-status">
          {value
            ? t('pinSet', { lat: value.lat.toFixed(5), lng: value.lng.toFixed(5) })
            : t('pinNone')}
        </span>
      </div>
      {message ? (
        <p role="alert" className="text-sm text-destructive">
          {message}
        </p>
      ) : null}
    </fieldset>
  );
}
