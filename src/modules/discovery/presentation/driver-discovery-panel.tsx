'use client';

import { SERVICE_AREA } from '@/config/service-area';
import { useState, type FormEvent } from 'react';
import { BadgeCheck, Briefcase, Languages, Loader2, MapPin, Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { PublicDriverSummaryDto } from '@/modules/discovery/infrastructure/discovery-repository';
import { EmptyState } from '@/components/common/empty-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/shared/utils/cn';

const DRIVER_PORTRAITS = ['/images/driver-1.jpg', '/images/driver-2.jpg', '/images/driver-3.jpg'];

const LANGUAGE_CHIPS = [
  { code: 'hi', label: 'Hindi' },
  { code: 'en', label: 'English' },
  { code: 'mr', label: 'Marathi' },
  { code: 'kn', label: 'Kannada' },
  { code: 'ur', label: 'Urdu' },
  { code: 'ta', label: 'Tamil' },
];

export function DriverDiscoveryPanel({
  initialDrivers,
}: {
  initialDrivers: PublicDriverSummaryDto[];
}) {
  const t = useTranslations('discovery');

  const [drivers, setDrivers] = useState<PublicDriverSummaryDto[]>(initialDrivers);
  const [city, setCity] = useState('');
  const [language, setLanguage] = useState('ALL');
  const [transmission, setTransmission] = useState('ALL');
  const [minExp, setMinExp] = useState('');
  const [sortBy, setSortBy] = useState<'recommended' | 'experience'>('recommended');
  const [loading, setLoading] = useState(false);

  async function runQuery(next: {
    city?: string;
    language?: string;
    transmission?: string;
    minExp?: string;
  }) {
    setLoading(true);
    try {
      const qCity = next.city ?? city;
      const qLang = next.language ?? language;
      const qTrans = next.transmission ?? transmission;
      const qMinExp = next.minExp ?? minExp;

      const params = new URLSearchParams();
      if (qCity.trim()) params.set('city', qCity.trim());
      if (qLang !== 'ALL') params.set('language', qLang);
      if (qTrans !== 'ALL') params.set('transmission', qTrans);
      if (qMinExp.trim()) params.set('minExperienceYears', qMinExp.trim());

      const res = await fetch(`/api/discovery/drivers?${params.toString()}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as { drivers: PublicDriverSummaryDto[] };
        setDrivers(data.drivers);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleSearch(e: FormEvent) {
    e.preventDefault();
    await runQuery({});
  }

  function handleReset() {
    setCity('');
    setLanguage('ALL');
    setTransmission('ALL');
    setMinExp('');
    void runQuery({ city: '', language: 'ALL', transmission: 'ALL', minExp: '' });
  }

  const sortedDrivers =
    sortBy === 'experience'
      ? [...drivers].sort((a, b) => (b.experienceYears ?? -1) - (a.experienceYears ?? -1))
      : drivers;

  return (
    <div className="space-y-6">
      {/* Top Search Criteria Bar (Stitch customer_portal_find_a_driver_search_map) */}
      <section
        aria-label="Trip Search Criteria"
        className="bg-surface-white rounded-xl border border-border p-4 shadow-sm"
      >
        <form
          onSubmit={handleSearch}
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6 items-end"
        >
          <label className="flex flex-col gap-1 lg:col-span-2">
            <span className="text-xs font-medium text-muted-foreground">
              {t('cityPlaceholder')}
            </span>
            <Input
              aria-label={t('cityPlaceholder')}
              placeholder={t('cityPlaceholder')}
              value={SERVICE_AREA.city}
              readOnly
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">{t('languageLabel')}</span>
            <Select value={language} onValueChange={setLanguage}>
              <SelectTrigger aria-label={t('languageLabel')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">{t('anyLanguage')}</SelectItem>
                <SelectItem value="en">English</SelectItem>
                <SelectItem value="hi">हिन्दी</SelectItem>
                <SelectItem value="mr">मराठी</SelectItem>
                <SelectItem value="kn">ಕನ್ನಡ</SelectItem>
                <SelectItem value="ur">اردو</SelectItem>
                <SelectItem value="ta">தமிழ்</SelectItem>
              </SelectContent>
            </Select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">
              {t('transmissionLabel')}
            </span>
            <Select value={transmission} onValueChange={setTransmission}>
              <SelectTrigger aria-label={t('transmissionLabel')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">{t('anyTransmission')}</SelectItem>
                <SelectItem value="MANUAL">{t('manual')}</SelectItem>
                <SelectItem value="AUTOMATIC">{t('automatic')}</SelectItem>
              </SelectContent>
            </Select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">
              {t('minExperienceLabel')}
            </span>
            <Input
              type="number"
              min={0}
              max={50}
              aria-label={t('minExperienceLabel')}
              placeholder={t('minExperienceLabel')}
              value={minExp}
              onChange={(e) => setMinExp(e.target.value)}
            />
          </label>

          <Button
            type="submit"
            disabled={loading}
            data-testid="search-drivers-btn"
            className="w-full"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Search className="h-4 w-4" />
            )}
            <span>{t('searchButton')}</span>
          </Button>
        </form>
      </section>

      {/* Results Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-bold text-primary">
            {sortedDrivers.length} · {t('title')}
          </h1>
          <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
        </div>

        <label className="flex items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">{t('sortLabel')}</span>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'recommended' | 'experience')}
            className="px-3 py-1.5 rounded-lg bg-surface-white text-foreground border border-border text-xs font-medium"
          >
            <option value="recommended">{t('sortRecommended')}</option>
            <option value="experience">{t('sortExperience')}</option>
          </select>
        </label>
      </div>

      {/* Filter Sidebar + Results Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside
          aria-label="Driver Filters"
          className="lg:col-span-3 bg-surface-white rounded-xl border border-border p-4 space-y-4"
        >
          <div className="flex items-center justify-between pb-2 border-b border-border">
            <h2 className="font-heading text-base font-bold text-primary">{t('filtersTitle')}</h2>
            <button
              type="button"
              onClick={handleReset}
              className="text-xs font-medium text-primary hover:underline"
            >
              {t('resetAll')}
            </button>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-foreground">{t('transmissionLabel')}</p>
            <div className="flex flex-col gap-1.5 text-sm">
              {[
                { val: 'ALL', label: t('anyTransmission') },
                { val: 'AUTOMATIC', label: t('automatic') },
                { val: 'MANUAL', label: t('manual') },
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => {
                    setTransmission(opt.val);
                    void runQuery({ transmission: opt.val });
                  }}
                  className={cn(
                    'text-start px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors',
                    transmission === opt.val
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-background text-foreground border-border hover:border-primary/40'
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-foreground">{t('languageLabel')}</p>
            <div className="flex flex-wrap gap-1.5">
              {LANGUAGE_CHIPS.map((chip) => {
                const active = language === chip.code;
                return (
                  <button
                    key={chip.code}
                    type="button"
                    onClick={() => {
                      const nextLang = active ? 'ALL' : chip.code;
                      setLanguage(nextLang);
                      void runQuery({ language: nextLang });
                    }}
                    className={cn(
                      'px-2.5 py-1 rounded-full text-xs font-medium border transition-colors',
                      active
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-background text-muted-foreground border-border hover:text-foreground'
                    )}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        <div className="lg:col-span-9 space-y-4">
          {sortedDrivers.length === 0 ? (
            <EmptyState title={t('emptyTitle')} description={t('emptyDesc')} />
          ) : (
            sortedDrivers.map((d, idx) => (
              <article
                key={d.driverProfileId}
                data-testid={`driver-card-${d.driverProfileId}`}
                className="overflow-hidden bg-surface-white rounded-xl border border-border p-5 hover:border-accent transition-colors flex flex-col md:flex-row md:items-center justify-between gap-5"
              >
                <div className="flex items-start gap-4 min-w-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={DRIVER_PORTRAITS[idx % DRIVER_PORTRAITS.length]}
                    alt={d.displayName}
                    width={64}
                    height={64}
                    className="h-16 w-16 rounded-lg object-cover border border-border shrink-0"
                  />
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-heading text-lg font-bold text-primary">
                        {d.displayName}
                      </h3>
                      <Badge variant="gold">
                        <BadgeCheck className="h-3 w-3 me-1" aria-hidden="true" />
                        <span>{d.isDemoData ? t('demoBadge') : t('verifiedBadge')}</span>
                      </Badge>
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{d.primaryCity ?? 'India'}</span>
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Briefcase className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                        <span>{t('yearsExperience', { years: d.experienceYears ?? 0 })}</span>
                      </span>
                      {d.languagesSpoken.length > 0 ? (
                        <span className="inline-flex items-center gap-1">
                          <Languages className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                          <span>{d.languagesSpoken.join(', ').toUpperCase()}</span>
                        </span>
                      ) : null}
                    </div>

                    {d.bio ? (
                      <p className="text-xs text-muted-foreground line-clamp-2">{d.bio}</p>
                    ) : null}

                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {d.transmissionExpertise.map((tr) => (
                        <Badge key={tr} variant="outline">
                          {tr}
                        </Badge>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex flex-row md:flex-col items-center md:items-end justify-between gap-2.5 pt-3 md:pt-0 border-t md:border-t-0 border-border shrink-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/drivers/${d.driverProfileId}`}>{t('viewProfile')}</Link>
                    </Button>
                    <Button asChild size="sm">
                      <Link href={`/customer/book?driverId=${d.driverProfileId}`}>
                        {t('bookNow')}
                      </Link>
                    </Button>
                  </div>
                </div>
              </article>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
