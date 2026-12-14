import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentSession } from '@/modules/identity';
import { PortalLogoutButtons } from '@/modules/identity/presentation/portal-logout-buttons';
import {
  getDriverPerformanceSummary,
  getDriverProfileDetails,
  getDriverVisibility,
  getDriverPeriodEarnings,
  isDriverOnlineNow,
  listDriverAvailability,
} from '@/modules/driver';
import { formatShortName } from '@/modules/driver/domain/period-ranges';
import { DriverAvailabilityPanel } from '@/modules/driver/presentation/driver-availability-panel';
import { DriverBookingsPanel } from '@/modules/driver/presentation/driver-bookings-panel';
import { DriverShell } from '@/modules/driver/presentation/driver-shell';
import { DriverVisibilityCard } from '@/modules/driver/presentation/driver-visibility-card';
import { listDriverBookings } from '@/modules/booking';
import { PushNotificationToggle } from '@/modules/notifications/presentation/push-notification-toggle';
import { listPendingCashForDriver } from '@/modules/payment';
import { listDriverTrips } from '@/modules/trip';
import { prisma } from '@/shared/database/prisma';
import { formatInrFromPaise } from '@/shared/utils/format';
import { RoadCar } from '@/components/common/road-car';
import { SiteHeader } from '@/components/layouts/site-header';
import { ErrorState } from '@/components/common/error-state';

export const dynamic = 'force-dynamic';

const ACTIVE_TRIP = ['DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'TRIP_IN_PROGRESS'];

export default async function DriverPortalPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const session = await getCurrentSession();
  if (!session) {
    redirect({ href: '/driver/login', locale });
  }

  const [tPortal, tDash, tBrand, tNotif, tPerf, tEarn, tReg, tPay, tHelp] = await Promise.all([
    getTranslations('portal'),
    getTranslations('driverDash'),
    getTranslations('brand'),
    getTranslations('notifications'),
    getTranslations('driverPerformance'),
    getTranslations('earnings'),
    getTranslations('driverReg'),
    getTranslations('payment'),
    getTranslations('help'),
  ]);

  if (!session!.roles.includes('DRIVER')) {
    return (
      <div className="min-h-screen flex flex-col">
        <SiteHeader />
        <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12">
          <ErrorState
            title={tPortal('unauthorizedTitle')}
            description={tPortal('unauthorizedDesc')}
          />
        </main>
      </div>
    );
  }

  const [
    driverProfile,
    availability,
    bookings,
    trips,
    performance,
    period,
    isOnline,
    details,
    visibility,
    pendingCash,
  ] = await Promise.all([
    prisma.driverProfile.findUnique({
      where: { userId: session!.userId },
      select: { onboardingStatus: true },
    }),
    listDriverAvailability(session!.userId),
    listDriverBookings(session!.userId),
    listDriverTrips(session!.userId),
    getDriverPerformanceSummary(session!.userId).catch(() => null),
    getDriverPeriodEarnings(session!.userId).catch(() => null),
    isDriverOnlineNow(session!.userId).catch(() => false),
    getDriverProfileDetails(session!.userId).catch(() => null),
    getDriverVisibility(session!.userId).catch(() => null),
    listPendingCashForDriver(session!.userId).catch(() => []),
  ]);
  // Languages and transmission are what customers filter on; prompt until they are provided.
  const profileIncomplete =
    details !== null &&
    (details.languagesSpoken.length === 0 || details.transmissionExpertise.length === 0);

  const activeTrip = trips.find((tr) => ACTIVE_TRIP.includes(tr.status)) ?? null;
  const status = driverProfile?.onboardingStatus ?? 'REGISTERED';
  const firstName = session!.fullName.trim().split(/\s+/)[0] ?? session!.fullName;
  const kycBadge: Record<string, { label: string; tone: string }> = {
    APPROVED: { label: tDash('kycVerified'), tone: 'bg-accent/25 text-primary' },
    KYC_PENDING: { label: tDash('kycPending'), tone: 'bg-accent/25 text-primary' },
    REGISTERED: { label: tDash('kycRegistered'), tone: 'bg-muted text-muted-foreground' },
    SUSPENDED: { label: tDash('kycSuspended'), tone: 'bg-destructive/10 text-destructive' },
  };
  const badge = kycBadge[status] ?? kycBadge['REGISTERED']!;
  const initials = session!.fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  const header = (
    <>
      <div className="flex items-center gap-2 min-w-0">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/icons/driversetu_pwa_icon_svg.svg"
          alt=""
          width={32}
          height={32}
          className="h-8 w-8 rounded-lg shrink-0"
        />
        <div className="min-w-0">
          <p className="font-heading text-base font-bold truncate">
            {formatShortName(session!.fullName) || tBrand('name')}
          </p>
          <p className="text-xs text-accent">{tDash('driverPartner')}</p>
        </div>
      </div>
      <a
        href="#availability"
        title={tDash('onlineHint')}
        className={
          isOnline
            ? 'inline-flex items-center gap-1.5 rounded-full bg-[#bfffd9] px-3 py-1.5 text-xs font-semibold text-[#003822]'
            : 'inline-flex items-center gap-1.5 rounded-full bg-[#ffedeb] px-3 py-1.5 text-xs font-semibold text-[#68000b]'
        }
      >
        <span
          className={`h-2 w-2 rounded-full ${isOnline ? 'bg-success' : 'bg-destructive'}`}
          aria-hidden="true"
        />
        <span>{isOnline ? tDash('online') : tDash('offline')}</span>
      </a>
    </>
  );

  const tile = 'rounded-xl border border-border bg-surface-white p-3 flex flex-col gap-0.5 min-w-0';

  return (
    <DriverShell header={header} active="home" activeTripId={activeTrip?.id} wide>
      <RoadCar tone="onLight" className="-mt-1" />
      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-12 lg:gap-6 lg:items-start">
        <div className="flex flex-col gap-4 lg:col-span-7">
          {pendingCash.length > 0 ? (
            <section
              data-testid="cash-to-collect"
              aria-label={tPay('cashDueTitle', { count: pendingCash.length })}
              className="rounded-xl border-2 border-accent bg-surface-white p-4 flex flex-col gap-3"
            >
              <h2 className="font-heading text-base font-bold text-primary">
                {tPay('cashDueTitle', { count: pendingCash.length })}
              </h2>
              <ul className="flex flex-col gap-2">
                {pendingCash.map((c) => (
                  <li key={c.paymentId}>
                    <Link
                      href={`/driver/trips/${c.tripId}`}
                      className="rounded-lg border border-border bg-background p-3 flex items-center justify-between gap-3 hover:border-primary"
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-primary break-words">
                          {c.customerName}
                        </span>
                        <span className="block font-mono text-xs text-muted-foreground tabular-nums">
                          {c.bookingRef}
                        </span>
                      </span>
                      <span className="shrink-0 text-end">
                        <span className="block font-heading text-base font-bold text-primary tabular-nums">
                          {formatInrFromPaise(c.amountPaise)}
                        </span>
                        <span className="block text-xs font-semibold text-primary">
                          {tDash('openTrip')}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {visibility ? <DriverVisibilityCard visibility={visibility} /> : null}
          {profileIncomplete ? (
            <Link
              href="/driver/register"
              data-testid="complete-profile-cta"
              className="rounded-xl border-2 border-accent bg-surface-white p-4 flex flex-col gap-1 hover:border-primary"
            >
              <p className="font-heading text-base font-bold text-primary">{tReg('ctaTitle')}</p>
              <p className="text-sm text-muted-foreground">{tReg('ctaDesc')}</p>
              <span className="text-sm font-semibold text-primary">{tReg('ctaButton')}</span>
            </Link>
          ) : null}
          <section className="rounded-xl border border-border bg-surface-white p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div
                aria-hidden="true"
                className="h-12 w-12 shrink-0 rounded-full border border-accent bg-primary-container flex items-center justify-center font-heading font-bold text-primary"
              >
                {initials || 'DS'}
              </div>
              <div className="min-w-0">
                <h1 className="font-heading text-base font-bold text-primary truncate">
                  {tDash('greeting', { name: firstName })}
                </h1>
                <span
                  className={`mt-0.5 inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${badge.tone}`}
                >
                  {badge.label}
                </span>
              </div>
            </div>
            <div className="text-end shrink-0">
              <p className="font-heading text-base font-bold text-primary tabular-nums">
                {performance?.averageRating != null
                  ? `${performance.averageRating.toFixed(1)} ★`
                  : tDash('noRating')}
              </p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {tDash('tripsCount', { count: performance?.completedTrips ?? 0 })}
              </p>
            </div>
          </section>

          <section aria-label={tEarn('pageTitle')} className="flex flex-col gap-1.5">
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['today', period?.todayPaise],
                  ['thisWeek', period?.weekPaise],
                  ['thisMonth', period?.monthPaise],
                ] as const
              ).map(([key, paise]) => (
                <div key={key} className={tile}>
                  <span className="text-xs text-muted-foreground">{tDash(key)}</span>
                  <span className="font-heading text-lg font-bold text-primary tabular-nums break-words">
                    {formatInrFromPaise(paise ?? 0)}
                  </span>
                </div>
              ))}
            </div>
            {period?.includesDemoData ? (
              <p className="text-xs text-muted-foreground">{tDash('demoNote')}</p>
            ) : null}
          </section>

          {activeTrip ? (
            <Link
              href={`/driver/trips/${activeTrip.id}`}
              className="rounded-xl border-2 border-accent bg-surface-white p-4 flex items-center justify-between gap-3 hover:border-primary"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-primary">{tDash('activeTripTitle')}</p>
                <p className="text-sm font-semibold text-primary break-words">
                  {activeTrip.customerName}
                </p>
                <p className="font-mono text-xs text-muted-foreground tabular-nums">
                  {activeTrip.bookingRef}
                </p>
              </div>
              <span className="shrink-0 text-sm font-semibold text-primary">
                {tDash('openTrip')}
              </span>
            </Link>
          ) : null}

          <DriverBookingsPanel initialBookings={bookings} trips={trips} />
        </div>
        <div className="flex flex-col gap-4 lg:col-span-5">
          <PushNotificationToggle />

          <section id="availability" className="scroll-mt-20">
            <DriverAvailabilityPanel initialSlots={availability} />
          </section>

          <nav
            aria-label={tDash('moreTitle')}
            className="lg:hidden rounded-xl border border-border bg-surface-white p-4 space-y-3"
          >
            <h2 className="font-heading text-base font-bold text-primary">{tDash('moreTitle')}</h2>
            <div className="flex flex-wrap gap-2">
              <Link
                href="/driver/performance"
                className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-primary hover:border-primary"
              >
                {tPerf('navPerformance')}
              </Link>
              <Link
                href="/driver/payouts"
                className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-primary hover:border-primary"
              >
                {tEarn('navPayouts')}
              </Link>
              <Link
                href="/driver/notifications"
                className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-primary hover:border-primary"
              >
                {tNotif('navNotifications')}
              </Link>
              <Link
                href="/driver/help"
                className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-primary hover:border-primary"
              >
                {tHelp('navHelp')}
              </Link>
            </div>
            <PortalLogoutButtons loginPath="/driver/login" />
          </nav>
        </div>
      </div>
    </DriverShell>
  );
}
