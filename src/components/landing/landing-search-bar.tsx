'use client';

import { useState } from 'react';
import { Calendar, Car, Clock, MapPin, Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { SERVICE_AREA, SERVICE_AREA_LABEL } from '@/config/service-area';
import { Button } from '@/components/ui/button';

export function LandingSearchBar() {
  const t = useTranslations('landing');
  const tDisc = useTranslations('discovery');
  const router = useRouter();
  const city = SERVICE_AREA.city;
  const [serviceType, setServiceType] = useState('HOURLY');
  const [transmission, setTransmission] = useState('AUTOMATIC');

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    const params = new URLSearchParams();
    if (city.trim()) params.set('city', city.trim());
    if (transmission) params.set('transmission', transmission);
    router.push(`/drivers?${params.toString()}`);
  }

  return (
    <form
      onSubmit={handleSearch}
      className="mx-auto -mt-10 relative z-20 max-w-6xl rounded-xl border border-border bg-surface-white p-4 shadow-lg sm:p-5"
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
        <div className="md:col-span-4 space-y-1">
          <label
            htmlFor="landing-pickup"
            className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
          >
            {t('searchPickupLabel')}
          </label>
          <div className="flex h-10 items-center gap-2 rounded-lg border border-input bg-background px-3">
            <MapPin className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
            <input
              id="landing-pickup"
              value={SERVICE_AREA_LABEL}
              readOnly
              aria-readonly="true"
              className="w-full bg-transparent text-sm text-foreground outline-none"
            />
          </div>
        </div>

        <div className="md:col-span-2 space-y-1">
          <label
            htmlFor="landing-service"
            className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
          >
            {t('searchServiceLabel')}
          </label>
          <div className="flex h-10 items-center gap-2 rounded-lg border border-input bg-background px-3">
            <Clock className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
            <select
              id="landing-service"
              value={serviceType}
              onChange={(e) => setServiceType(e.target.value)}
              className="w-full bg-transparent text-sm text-foreground outline-none"
            >
              <option value="HOURLY">{t('srvHourlyTitle')}</option>
              <option value="HALF_DAY">{t('srvHalfDayTitle')}</option>
              <option value="FULL_DAY">{t('srvFullDayTitle')}</option>
              <option value="OUTSTATION">{t('srvOutstationTitle')}</option>
            </select>
          </div>
        </div>

        <div className="md:col-span-2 space-y-1">
          <label
            htmlFor="landing-vehicle"
            className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
          >
            {tDisc('transmissionLabel')}
          </label>
          <div className="flex h-10 items-center gap-2 rounded-lg border border-input bg-background px-3">
            <Car className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
            <select
              id="landing-vehicle"
              value={transmission}
              onChange={(e) => setTransmission(e.target.value)}
              className="w-full bg-transparent text-sm text-foreground outline-none"
            >
              <option value="AUTOMATIC">{tDisc('automatic')}</option>
              <option value="MANUAL">{tDisc('manual')}</option>
              <option value="">{tDisc('anyTransmission')}</option>
            </select>
          </div>
        </div>

        <div className="md:col-span-2 space-y-1">
          <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {t('searchDateLabel')}
          </span>
          <div className="flex h-10 items-center gap-2 rounded-lg border border-input bg-background px-3 text-sm text-foreground">
            <Calendar className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
            <span className="truncate">{t('searchDatePlaceholder')}</span>
          </div>
        </div>

        <div className="md:col-span-2">
          <Button type="submit" className="w-full h-10 gap-2">
            <Search className="h-4 w-4" aria-hidden="true" />
            <span>{t('searchButton')}</span>
          </Button>
        </div>
      </div>
    </form>
  );
}
