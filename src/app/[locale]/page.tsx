import {
  ArrowRight,
  BadgeCheck,
  Briefcase,
  Calendar,
  Car,
  CheckCircle2,
  Clock,
  Download,
  KeyRound,
  MapPin,
  Navigation,
  Plane,
  ShieldCheck,
  Siren,
  SlidersHorizontal,
  Star,
  UserCheck,
} from 'lucide-react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { redirectAuthenticatedToDashboard } from '@/modules/identity';
import { searchEligibleDrivers } from '@/modules/discovery';
import { SiteFooter } from '@/components/layouts/site-footer';
import { SiteHeader } from '@/components/layouts/site-header';
import { RoadCar } from '@/components/common/road-car';
import { LandingSearchBar } from '@/components/landing/landing-search-bar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export const dynamic = 'force-dynamic';

const DRIVER_PORTRAITS = ['/images/driver-1.jpg', '/images/driver-2.jpg', '/images/driver-3.jpg'];

export default async function LocaleHomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  // Signed-in visitors go straight to their dashboard until they sign out.
  await redirectAuthenticatedToDashboard(locale);

  const [t, discoveryResult] = await Promise.all([
    getTranslations('landing'),
    searchEligibleDrivers({ page: 1, pageSize: 3 }).catch(() => ({ drivers: [] })),
  ]);
  const featuredDrivers = discoveryResult.drivers;

  const serviceCards = [
    { icon: Clock, title: t('srvHourlyTitle'), desc: t('srvHourlyDesc') },
    { icon: Calendar, title: t('srvHalfDayTitle'), desc: t('srvHalfDayDesc') },
    { icon: Car, title: t('srvFullDayTitle'), desc: t('srvFullDayDesc') },
    { icon: Navigation, title: t('srvOutstationTitle'), desc: t('srvOutstationDesc') },
    { icon: Plane, title: t('srvAirportTitle'), desc: t('srvAirportDesc') },
    { icon: Briefcase, title: t('srvCorporateTitle'), desc: t('srvCorporateDesc') },
    { icon: SlidersHorizontal, title: t('srvMonthlyTitle'), desc: t('srvMonthlyDesc') },
    { icon: Siren, title: t('srvEmergencyTitle'), desc: t('srvEmergencyDesc'), urgent: true },
  ];

  const fallbackDrivers = [
    {
      id: 'demo-1',
      displayName: 'Rajeshwar Kulkarni',
      experienceYears: 9,
      primaryCity: 'Jabalpur',
      languagesSpoken: ['Hindi', 'English'],
      transmissionExpertise: ['Sedan', 'Luxury', 'Auto'],
      hourlyRateInr: 299,
      ratingText: '4.9 ★ (112 trips)',
    },
    {
      id: 'demo-2',
      displayName: 'Vikramjit Singh',
      experienceYears: 14,
      primaryCity: 'Jabalpur',
      languagesSpoken: ['Hindi', 'English'],
      transmissionExpertise: ['SUV', 'MUV', 'Highway'],
      hourlyRateInr: 329,
      ratingText: '4.8 ★ (205 trips)',
    },
    {
      id: 'demo-3',
      displayName: 'Anita Deshmukh',
      experienceYears: 6,
      primaryCity: 'Jabalpur',
      languagesSpoken: ['Hindi', 'English'],
      transmissionExpertise: ['EV', 'Automatic', 'Sedan'],
      hourlyRateInr: 299,
      ratingText: '5.0 ★ (78 trips)',
    },
  ];

  const displayDrivers =
    featuredDrivers.length > 0
      ? featuredDrivers.slice(0, 3).map((d) => ({
          id: d.driverProfileId,
          displayName: d.displayName,
          experienceYears: d.experienceYears ?? 0,
          primaryCity: d.primaryCity ?? 'Jabalpur',
          languagesSpoken: d.languagesSpoken,
          transmissionExpertise: d.transmissionExpertise,
          hourlyRateInr: 299,
          ratingText: null as string | null,
        }))
      : fallbackDrivers;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <SiteHeader />

      <main className="flex-1">
        {/* 1. Hero Section (#102746 Midnight Navy) */}
        <section className="bg-primary text-primary-foreground pb-20 pt-10 sm:pt-14">
          <div className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-4 sm:px-6 lg:grid-cols-2 lg:items-center lg:px-8">
            <div className="space-y-6">
              <span className="inline-flex items-center gap-2 rounded-full border border-accent/40 bg-accent/10 px-3.5 py-1 text-xs font-medium text-accent">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('heroPill')}</span>
              </span>

              <h1 className="font-heading text-4xl font-bold tracking-tight text-primary-foreground sm:text-5xl lg:text-[52px] lg:leading-[1.1]">
                {t('heroTitle')}
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-primary-foreground/80 sm:text-lg">
                {t('heroSubtitle')}
              </p>

              <div className="flex flex-wrap gap-3 pt-1">
                <Button
                  asChild
                  size="lg"
                  className="bg-accent text-primary hover:bg-accent/90 font-semibold"
                >
                  <Link href="/drivers">
                    <span>{t('ctaFindDriver')}</span>
                    <ArrowRight className="h-4 w-4 ms-2 rtl:rotate-180" aria-hidden="true" />
                  </Link>
                </Button>
                <Button
                  asChild
                  size="lg"
                  variant="outline"
                  className="border-primary-foreground/30 bg-transparent text-primary-foreground hover:bg-primary-foreground/10"
                >
                  <Link href="/driver/login">{t('ctaBecomeDriver')}</Link>
                </Button>
              </div>

              <div className="grid grid-cols-3 gap-4 border-t border-primary-foreground/15 pt-6">
                <div>
                  <p className="font-heading text-xl font-bold text-primary-foreground sm:text-2xl">
                    {t('statDriversValue')}
                  </p>
                  <p className="text-xs text-primary-foreground/70">{t('statDriversLabel')}</p>
                </div>
                <div>
                  <p className="font-heading text-xl font-bold text-primary-foreground sm:text-2xl">
                    {t('statCitiesValue')}
                  </p>
                  <p className="text-xs text-primary-foreground/70">{t('statCitiesLabel')}</p>
                </div>
                <div>
                  <p className="font-heading text-xl font-bold text-accent sm:text-2xl">
                    {t('statRatingValue')}
                  </p>
                  <p className="text-xs text-primary-foreground/70">{t('statRatingLabel')}</p>
                </div>
              </div>
            </div>

            <div>
              <div className="overflow-hidden rounded-xl border border-primary-foreground/15 shadow-2xl">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/hero-chauffeur.jpg"
                  alt="DriverSetu professional chauffeur opening customer sedan door"
                  className="h-72 w-full object-cover sm:h-96 lg:h-[420px]"
                />
              </div>
            </div>
          </div>
          <RoadCar tone="onDark" className="mx-auto mt-8 max-w-7xl" />
        </section>

        {/* 2. Floating Search Bar */}
        <div className="px-4 sm:px-6 lg:px-8">
          <LandingSearchBar />
        </div>

        {/* 3. How DriverSetu works */}
        <section id="how-it-works" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="space-y-2">
            <h2 className="font-heading text-2xl font-bold text-primary sm:text-3xl">
              {t('howTitle')}
            </h2>
            <p className="text-sm text-muted-foreground sm:text-base">{t('howSubtitle')}</p>
          </div>

          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {[
              {
                icon: MapPin,
                title: t('how1Title'),
                desc: t('how1Desc'),
                tint: 'bg-blue-50 text-primary',
              },
              {
                icon: UserCheck,
                title: t('how2Title'),
                desc: t('how2Desc'),
                tint: 'bg-amber-50 text-amber-800',
              },
              {
                icon: KeyRound,
                title: t('how3Title'),
                desc: t('how3Desc'),
                tint: 'bg-emerald-50 text-emerald-700',
              },
            ].map((step) => {
              const Icon = step.icon;
              return (
                <div
                  key={step.title}
                  className="rounded-xl border border-border bg-surface-white p-6 space-y-3"
                >
                  <div
                    className={`inline-flex h-10 w-10 items-center justify-center rounded-lg ${step.tint}`}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h3 className="font-heading text-lg font-bold text-primary">{step.title}</h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">{step.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* 4. Chauffeur services for every schedule */}
        <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-heading text-2xl font-bold text-primary sm:text-3xl">
                {t('servicesTitle')}
              </h2>
              <p className="text-sm text-muted-foreground sm:text-base">{t('servicesSubtitle')}</p>
            </div>
            <Link
              href="/calculator"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
            >
              <span>{t('servicesCompare')}</span>
              <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
            </Link>
          </div>

          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {serviceCards.map((srv) => {
              const Icon = srv.icon;
              return (
                <div
                  key={srv.title}
                  className="rounded-xl border border-border bg-surface-white p-5 space-y-2.5"
                >
                  <div
                    className={`inline-flex h-9 w-9 items-center justify-center rounded-lg ${
                      srv.urgent ? 'bg-destructive/10 text-destructive' : 'bg-muted text-primary'
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <h3 className="font-heading text-base font-bold text-primary">{srv.title}</h3>
                  <p className="text-xs leading-relaxed text-muted-foreground">{srv.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* 5. Featured verified drivers */}
        <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-heading text-2xl font-bold text-primary sm:text-3xl">
                {t('featuredTitle')}
              </h2>
              <p className="text-sm text-muted-foreground sm:text-base">{t('featuredSubtitle')}</p>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href="/drivers">{t('featuredBrowseAll')}</Link>
            </Button>
          </div>

          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {displayDrivers.map((drv, idx) => (
              <div
                key={drv.id}
                className="overflow-hidden rounded-xl border border-border bg-surface-white p-5 space-y-4"
              >
                <div className="flex items-start gap-3.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={DRIVER_PORTRAITS[idx % DRIVER_PORTRAITS.length]}
                    alt={drv.displayName}
                    width={56}
                    height={56}
                    className="h-14 w-14 rounded-lg object-cover border border-border shrink-0"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <h3 className="font-heading text-base font-bold text-primary truncate">
                      {drv.displayName}
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {drv.experienceYears} yrs exp · {drv.primaryCity}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="gold" className="text-[10px]">
                        <BadgeCheck className="h-3 w-3 me-1" />
                        {t('featuredVerifiedBadge')}
                      </Badge>
                      <Badge variant="success" className="text-[10px]">
                        {t('featuredAvailableBadge')}
                      </Badge>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 border-t border-border pt-3 text-xs">
                  <div>
                    <p className="text-muted-foreground">{t('featuredLanguages')}</p>
                    <p className="font-medium text-foreground truncate">
                      {drv.languagesSpoken.join(', ') || 'Hindi, English'}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">{t('featuredExpertise')}</p>
                    <p className="font-medium text-foreground truncate">
                      {drv.transmissionExpertise.join(', ') || 'Manual, Automatic'}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">{t('featuredBaseRate')}</p>
                    <p className="font-mono font-bold text-primary">₹{drv.hourlyRateInr}/hr</p>
                  </div>
                  {drv.ratingText ? (
                    <div>
                      <p className="text-muted-foreground">{t('featuredRatingDemo')}</p>
                      <p className="font-medium text-foreground">{drv.ratingText}</p>
                    </div>
                  ) : null}
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <Button asChild variant="outline" size="sm">
                    <Link href={drv.id.startsWith('demo-') ? '/drivers' : `/drivers/${drv.id}`}>
                      {t('featuredViewProfile')}
                    </Link>
                  </Button>
                  <Button asChild size="sm">
                    <Link
                      href={
                        drv.id.startsWith('demo-')
                          ? '/drivers'
                          : `/customer/book?driverId=${drv.id}`
                      }
                    >
                      {t('featuredBookNow')}
                    </Link>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 6. Four-step driver verification (#102746 Midnight Navy) */}
        <section className="bg-primary text-primary-foreground py-16">
          <div className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-4 sm:px-6 lg:grid-cols-[5fr_7fr] lg:items-center lg:px-8">
            <div className="space-y-5">
              <h2 className="font-heading text-3xl font-bold tracking-tight text-primary-foreground">
                {t('verifyTitle')}
              </h2>
              <p className="text-sm leading-relaxed text-primary-foreground/80 sm:text-base">
                {t('verifySubtitle')}
              </p>
              <Button asChild className="bg-accent text-primary hover:bg-accent/90 font-semibold">
                <Link href="/drivers">{t('verifyCta')}</Link>
              </Button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {[
                { icon: ShieldCheck, title: t('verify1Title'), desc: t('verify1Desc') },
                { icon: BadgeCheck, title: t('verify2Title'), desc: t('verify2Desc') },
                { icon: Car, title: t('verify3Title'), desc: t('verify3Desc') },
                { icon: KeyRound, title: t('verify4Title'), desc: t('verify4Desc') },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="rounded-xl border border-primary-foreground/15 bg-primary-foreground/5 p-5 space-y-2"
                  >
                    <Icon className="h-5 w-5 text-accent" aria-hidden="true" />
                    <h3 className="font-heading text-base font-bold text-primary-foreground">
                      {item.title}
                    </h3>
                    <p className="text-xs leading-relaxed text-primary-foreground/75">
                      {item.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 7. Testimonials & Install DriverSetu Web App */}
        <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2 lg:items-start">
            <div className="space-y-5">
              <h2 className="font-heading text-2xl font-bold text-primary sm:text-3xl">
                {t('testimonialsTitle')}
              </h2>

              <div className="space-y-4">
                {[
                  { text: t('quote1Text'), author: t('quote1Author') },
                  { text: t('quote2Text'), author: t('quote2Author') },
                ].map((q) => (
                  <div
                    key={q.author}
                    className="rounded-xl border border-border bg-surface-white p-5 space-y-2.5"
                  >
                    <div className="flex gap-1 text-accent">
                      {[1, 2, 3, 4, 5].map((s) => (
                        <Star key={s} className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      ))}
                    </div>
                    <p className="text-sm leading-relaxed text-foreground">{q.text}</p>
                    <p className="text-xs font-medium text-muted-foreground">{q.author}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-surface-white p-6 space-y-5">
              <div className="overflow-hidden rounded-lg border border-border">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/pwa-car-interior.jpg"
                  alt="DriverSetu Progressive Web App on smartphone inside a car"
                  className="h-52 w-full object-cover"
                />
              </div>

              <div className="space-y-2">
                <h3 className="font-heading text-xl font-bold text-primary">{t('pwaTitle')}</h3>
                <p className="text-sm text-muted-foreground">{t('pwaDesc')}</p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button asChild size="sm">
                  <Link href="/customer">
                    <Download className="h-4 w-4 me-1.5" aria-hidden="true" />
                    <span>{t('pwaButton')}</span>
                  </Link>
                </Button>
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  {t('pwaNote')}
                </span>
              </div>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter audience="public" />
    </div>
  );
}
