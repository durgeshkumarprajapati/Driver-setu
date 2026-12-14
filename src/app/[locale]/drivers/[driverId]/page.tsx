import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Briefcase,
  Languages,
  MapPin,
  Star,
} from 'lucide-react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { Link } from '@/i18n/navigation';
import { getAdminPricingConfig } from '@/modules/administration';
import { getCurrentSession, redirectAuthenticatedToDashboard } from '@/modules/identity';
import { getEligibleDriverProfile } from '@/modules/discovery';
import { CustomerShell } from '@/modules/customer/presentation/components/customer-shell';
import { prisma } from '@/shared/database/prisma';
import { SiteFooter } from '@/components/layouts/site-footer';
import { SiteHeader } from '@/components/layouts/site-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export const dynamic = 'force-dynamic';

const DRIVER_PORTRAITS = ['/images/driver-1.jpg', '/images/driver-2.jpg', '/images/driver-3.jpg'];

function getPortraitForId(id: string): string {
  let sum = 0;
  for (let i = 0; i < id.length; i += 1) {
    sum += id.charCodeAt(i);
  }
  return DRIVER_PORTRAITS[sum % DRIVER_PORTRAITS.length]!;
}

function formatInr(paise: number): string {
  return `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;
}

export default async function DriverProfileDetailPage({
  params,
}: {
  params: Promise<{ locale: string; driverId: string }>;
}) {
  const { locale, driverId } = await params;
  setRequestLocale(locale);

  const session = await getCurrentSession();
  if (session && !session.roles.includes('CUSTOMER')) {
    await redirectAuthenticatedToDashboard(locale);
  }

  const t = await getTranslations('discovery');

  let driver;
  try {
    driver = await getEligibleDriverProfile(driverId);
  } catch {
    notFound();
  }

  const [pricing, publishedReviews, ratingAgg] = await Promise.all([
    getAdminPricingConfig(),
    prisma.tripReview.findMany({
      where: { driverProfileId: driver.driverProfileId, moderationStatus: 'PUBLISHED' },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: {
        id: true,
        rating: true,
        comment: true,
        createdAt: true,
        customer: { select: { fullName: true } },
      },
    }),
    // Average and count over ALL published reviews, not just the five shown
    prisma.tripReview.aggregate({
      where: { driverProfileId: driver.driverProfileId, moderationStatus: 'PUBLISHED' },
      _avg: { rating: true },
      _count: { _all: true },
    }),
  ]);

  const portraitUrl = getPortraitForId(driver.driverProfileId);
  const avgRating =
    ratingAgg._count._all > 0 && ratingAgg._avg.rating !== null
      ? ratingAgg._avg.rating.toFixed(1)
      : null;
  const reviewCount = ratingAgg._count._all;

  const content = (
    <>
      {/* Contextual Back Bar */}
      <div className="border-b border-border bg-surface-white">
        <div className="mx-auto flex h-12 max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link
            href="/drivers"
            className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline"
          >
            <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
            <span>{t('backToSearch')}</span>
          </Link>
        </div>
      </div>

      {/* Two-Column Stitch Driver Profile Layout */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 8 Columns: Hero Profile, About & Expertise, Published Reviews */}
        <div className="lg:col-span-8 space-y-6">
          {/* Hero Profile Card */}
          <section className="bg-surface-white rounded-xl border border-border p-6 flex flex-col sm:flex-row items-start gap-6">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={portraitUrl}
              alt={driver.displayName}
              width={96}
              height={96}
              className="h-24 w-24 rounded-xl object-cover border-2 border-accent shrink-0"
            />

            <div className="flex-1 min-w-0 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-heading text-2xl sm:text-3xl font-bold text-primary">
                  {driver.displayName}
                </h1>
                <Badge variant="gold">
                  <BadgeCheck className="h-3.5 w-3.5 me-1" aria-hidden="true" />
                  <span>{driver.isDemoData ? t('demoBadge') : 'Verified'}</span>
                </Badge>
              </div>

              <p className="text-sm text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1">
                {driver.experienceYears !== null ? (
                  <span className="inline-flex items-center gap-1">
                    <Briefcase className="h-4 w-4 text-primary" aria-hidden="true" />
                    <span>{t('yearsExperience', { years: driver.experienceYears })}</span>
                  </span>
                ) : null}
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-4 w-4 text-primary" aria-hidden="true" />
                  <span>{driver.primaryCity ?? 'India'}</span>
                </span>
              </p>

              <div className="grid grid-cols-3 gap-4 pt-3 border-t border-border">
                <div>
                  <p className="font-heading text-lg font-bold text-primary tabular-nums">
                    {avgRating ? `${avgRating} ★` : '—'}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t('reviewsCount', { count: reviewCount })}
                  </p>
                </div>
                <div>
                  <p className="font-heading text-lg font-bold text-primary tabular-nums">
                    {driver.experienceYears ?? '—'} Yrs
                  </p>
                  <p className="text-xs text-muted-foreground">{t('experienceLabel')}</p>
                </div>
                <div>
                  <p className="font-heading text-lg font-bold text-primary tabular-nums">
                    {driver.serviceAreas.length}
                  </p>
                  <p className="text-xs text-muted-foreground">{t('serviceAreas')}</p>
                </div>
              </div>
            </div>
          </section>

          {/* About & Expertise */}
          <section className="bg-surface-white rounded-xl border border-border p-6 space-y-5">
            {driver.bio ? (
              <div className="space-y-1.5">
                <h2 className="font-heading text-lg font-bold text-primary">{t('aboutDriver')}</h2>
                <p className="text-sm text-muted-foreground leading-relaxed">{driver.bio}</p>
              </div>
            ) : null}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-4 border-t border-border">
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Languages className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  <span>{t('languagesSpoken')}</span>
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {driver.languagesSpoken.length > 0 ? (
                    driver.languagesSpoken.map((lang) => (
                      <Badge key={lang} variant="outline">
                        {lang.toUpperCase()}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-sm text-muted-foreground">—</span>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {t('transmissionLabel')}
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {driver.transmissionExpertise.map((tr) => (
                    <Badge key={tr} variant="outline">
                      {tr}
                    </Badge>
                  ))}
                </div>
              </div>
            </div>

            {driver.serviceAreas.length > 0 ? (
              <div className="space-y-2 pt-4 border-t border-border">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {t('serviceAreas')}
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {driver.serviceAreas.map((sa, idx) => (
                    <Badge key={idx} variant="outline">
                      {[sa.area, sa.city, sa.state].filter(Boolean).join(', ')}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}
          </section>

          {/* Published Customer Reviews */}
          <section className="bg-surface-white rounded-xl border border-border p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-heading text-lg font-bold text-primary">
                {t('customerReviewsTitle', { count: reviewCount })}
              </h2>
              {avgRating ? (
                <span className="text-sm font-semibold text-primary tabular-nums">
                  {avgRating} ★
                </span>
              ) : null}
            </div>

            {publishedReviews.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('noReviews')}</p>
            ) : (
              <div className="space-y-3">
                {publishedReviews.map((rev) => (
                  <article
                    key={rev.id}
                    className="p-4 rounded-lg bg-background border border-border space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-primary">
                        {rev.customer.fullName}
                      </span>
                      <Badge variant="gold" className="tabular-nums">
                        <Star className="h-3 w-3 me-1 fill-current" aria-hidden="true" />
                        {rev.rating}.0
                      </Badge>
                    </div>
                    {rev.comment ? (
                      <p className="text-sm text-muted-foreground">{rev.comment}</p>
                    ) : null}
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right 4 Columns: Sticky Configured Fare Summary & Book CTA */}
        <aside className="lg:col-span-4 bg-surface-white rounded-xl border border-border p-6 space-y-5 sticky top-24 shadow-sm">
          <div>
            <span className="text-xs font-medium text-muted-foreground">
              Demo Hourly Rate (Configurable)
            </span>
            <p className="font-heading text-3xl font-bold text-primary tabular-nums mt-0.5">
              {formatInr(pricing.cityHourlyBasePaise)}{' '}
              <span className="text-sm font-normal text-muted-foreground">/ hr</span>
            </p>
          </div>

          <div className="space-y-2 p-4 rounded-lg bg-background border border-border text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">{t('hourlyBase')}</span>
              <span className="font-mono font-semibold text-primary tabular-nums">
                {formatInr(pricing.cityHourlyBasePaise)} / hr
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">{t('hours4Est')}</span>
              <span className="font-mono font-semibold text-primary tabular-nums">
                {formatInr(pricing.cityHourlyBasePaise * 4)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">{t('hours8Est')}</span>
              <span className="font-mono font-semibold text-primary tabular-nums">
                {formatInr(pricing.cityHourlyBasePaise * 8)}
              </span>
            </div>
          </div>

          <Button
            asChild
            size="lg"
            data-testid="book-this-driver-btn"
            className="w-full bg-accent text-primary hover:bg-accent/90 font-semibold"
          >
            <Link href={`/customer/book?driverId=${driver.driverProfileId}`}>
              <span>{t('bookThisDriver')}</span>
              <ArrowRight className="h-4 w-4 ms-2 rtl:rotate-180" aria-hidden="true" />
            </Link>
          </Button>

          <p className="text-[11px] text-center text-muted-foreground">
            {t('estimateNote')}{' '}
            <Link href="/calculator" className="text-primary underline">
              Fare Calculator
            </Link>
          </p>
        </aside>
      </main>
    </>
  );

  if (session?.roles.includes('CUSTOMER')) {
    return (
      <CustomerShell
        active="drivers"
        fullName={session.fullName}
        contactLabel={session.mobileNumber ?? session.email ?? ''}
        userId={session.userId}
      >
        {content}
      </CustomerShell>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <SiteHeader />
      {content}
      <SiteFooter audience="public" />
    </div>
  );
}
