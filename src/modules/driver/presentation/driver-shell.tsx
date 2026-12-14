import type { ReactNode } from 'react';
import { SiteFooter } from '@/components/layouts/site-footer';
import {
  Bell,
  BellRing,
  CalendarDays,
  Car,
  Headset,
  IdCard,
  Landmark,
  LayoutDashboard,
  LifeBuoy,
  Star,
  UserRound,
  Wallet,
  type LucideIcon,
  History,
} from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { getCurrentSession } from '@/modules/identity';
import { PortalLogoutButtons } from '@/modules/identity/presentation/portal-logout-buttons';
import { getUnreadNotificationCount } from '@/modules/notifications';
import { cn } from '@/shared/utils/cn';

export type DriverTabKey =
  | 'home'
  | 'active'
  | 'earnings'
  | 'kyc'
  | 'payouts'
  | 'performance'
  | 'notifications'
  | 'profile'
  | 'calendar'
  | 'trips'
  | 'support'
  | 'notificationSettings'
  | 'help';

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || 'DS'
  );
}

/**
 * Driver portal shell.
 *  - Phones (Stitch driver_portal_* mobile design): sticky Midnight Navy top bar + fixed 4-tab bottom bar.
 *  - Desktop (lg+): the bottom bar is replaced by a navy left sidebar (same pattern as the customer
 *    and admin portals) with every driver section, an unread badge and sign-out.
 * Accessible link names keep the established labels ("Earnings", "Payouts", "KYC & Verification",
 * "Performance & Ratings", "Notifications"); only one of the two navs is ever visible.
 */
export async function DriverShell({
  header,
  active,
  activeTripId,
  wide = false,
  children,
}: {
  header: ReactNode;
  active: DriverTabKey | null;
  /** When set, the Active item links to this trip; otherwise it is shown as unavailable. */
  activeTripId?: string | null;
  /** Wider desktop content area (dashboard uses two columns). */
  wide?: boolean;
  children: ReactNode;
}) {
  const session = await getCurrentSession();
  const [t, tEarn, tKyc, tPerf, tNotif, tBrand, tReg, tHelp, tFeat, unread] = await Promise.all([
    getTranslations('driverDash'),
    getTranslations('earnings'),
    getTranslations('kyc'),
    getTranslations('driverPerformance'),
    getTranslations('notifications'),
    getTranslations('brand'),
    getTranslations('driverReg'),
    getTranslations('help'),
    getTranslations('featureNav'),
    session ? getUnreadNotificationCount(session.userId).catch(() => 0) : Promise.resolve(0),
  ]);

  const sidebarItems: Array<{
    key: DriverTabKey;
    href: string | null;
    label: string;
    icon: LucideIcon;
    badge?: number;
  }> = [
    { key: 'home', href: '/driver', label: t('tabHome'), icon: LayoutDashboard },
    {
      key: 'active',
      href: activeTripId ? `/driver/trips/${activeTripId}` : null,
      label: t('tabActive'),
      icon: Car,
    },
    { key: 'earnings', href: '/driver/earnings', label: tEarn('navEarnings'), icon: Wallet },
    { key: 'payouts', href: '/driver/payouts', label: tEarn('navPayouts'), icon: Landmark },
    { key: 'performance', href: '/driver/performance', label: tPerf('navPerformance'), icon: Star },
    {
      key: 'notifications',
      href: '/driver/notifications',
      label: tNotif('navNotifications'),
      icon: Bell,
      badge: unread > 0 ? unread : undefined,
    },
    { key: 'profile', href: '/driver/register', label: tReg('navProfile'), icon: UserRound },
    { key: 'kyc', href: '/driver/kyc', label: tKyc('navKyc'), icon: IdCard },
    { key: 'trips', href: '/driver/trips', label: tFeat('navTripHistory'), icon: History },
    { key: 'calendar', href: '/driver/calendar', label: tFeat('navCalendar'), icon: CalendarDays },
    { key: 'support', href: '/driver/support', label: tFeat('navSupport'), icon: Headset },
    {
      key: 'notificationSettings',
      href: '/driver/notification-settings',
      label: tFeat('navNotificationSettings'),
      icon: BellRing,
    },
    { key: 'help', href: '/driver/help', label: tHelp('navHelp'), icon: LifeBuoy },
  ];

  const tabBase = 'flex flex-col items-center justify-center gap-0.5 text-xs font-medium';
  const tone = (on: boolean) => (on ? 'text-primary' : 'text-muted-foreground');

  return (
    <div className="min-h-screen bg-background text-foreground flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 shrink-0 bg-primary text-primary-foreground h-screen sticky top-0 border-e border-primary-foreground/15">
        <div className="h-16 px-6 flex items-center gap-2.5 border-b border-primary-foreground/15 shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/icons/driversetu_pwa_icon_svg.svg"
            alt=""
            width={32}
            height={32}
            className="h-8 w-8 rounded-lg shrink-0"
          />
          <div className="min-w-0">
            <span className="font-heading text-base font-bold leading-tight block">
              {tBrand('name')}
            </span>
            <span className="text-xs text-accent block truncate">{t('driverPartner')}</span>
          </div>
        </div>

        <nav
          aria-label={t('navAria')}
          className="flex-1 overflow-y-auto px-2.5 py-4 flex flex-col gap-1"
        >
          {sidebarItems.map(({ key, href, label, icon: Icon, badge }) => {
            const body = (
              <>
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{label}</span>
                </span>
                {badge ? (
                  <span className="px-2 py-0.5 rounded-full bg-accent text-primary text-xs font-bold tabular-nums">
                    {badge}
                  </span>
                ) : null}
              </>
            );
            const rowClass =
              'flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors';
            return href ? (
              <Link
                key={key}
                href={href}
                aria-current={active === key ? 'page' : undefined}
                className={cn(
                  rowClass,
                  active === key
                    ? 'bg-primary-foreground/15 text-accent'
                    : 'text-primary-foreground/85 hover:bg-primary-foreground/10 hover:text-primary-foreground'
                )}
              >
                {body}
              </Link>
            ) : (
              <span
                key={key}
                role="link"
                aria-disabled="true"
                title={t('noActiveTrip')}
                className={cn(rowClass, 'text-primary-foreground/40 cursor-not-allowed')}
              >
                {body}
              </span>
            );
          })}
        </nav>

        <div className="p-4 border-t border-primary-foreground/15 space-y-3 shrink-0">
          {session ? (
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-accent text-primary font-heading font-bold flex items-center justify-center shrink-0">
                {initials(session.fullName)}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold truncate">{session.fullName}</p>
                <p className="text-xs text-primary-foreground/70 truncate tabular-nums">
                  {session.mobileNumber ?? session.email ?? ''}
                </p>
              </div>
            </div>
          ) : null}
          <PortalLogoutButtons loginPath="/driver/login" tone="onDark" />
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 min-h-16 bg-primary text-primary-foreground px-4 lg:px-8 flex items-center justify-between gap-2">
          {header}
        </header>

        <main
          className={cn(
            'flex-1 w-full mx-auto flex flex-col gap-4 p-4 pb-24 lg:p-8 lg:pb-8',
            wide ? 'max-w-2xl lg:max-w-6xl' : 'max-w-2xl lg:max-w-3xl'
          )}
        >
          {children}
        </main>
        <SiteFooter audience="driver" />
      </div>

      {/* Phone bottom navigation (Stitch) */}
      <nav
        aria-label={t('navAria')}
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-surface-white border-t border-border grid grid-cols-4 h-16"
      >
        <Link
          href="/driver"
          aria-current={active === 'home' ? 'page' : undefined}
          className={cn(tabBase, tone(active === 'home'))}
        >
          <LayoutDashboard className="h-5 w-5" aria-hidden="true" />
          <span>{t('tabHome')}</span>
        </Link>

        {activeTripId ? (
          <Link
            href={`/driver/trips/${activeTripId}`}
            aria-current={active === 'active' ? 'page' : undefined}
            className={cn(tabBase, tone(active === 'active'))}
          >
            <Car className="h-5 w-5" aria-hidden="true" />
            <span>{t('tabActive')}</span>
          </Link>
        ) : (
          <span
            role="link"
            aria-disabled="true"
            title={t('noActiveTrip')}
            className={cn(tabBase, 'text-muted-foreground/50 cursor-not-allowed')}
          >
            <Car className="h-5 w-5" aria-hidden="true" />
            <span>{t('tabActive')}</span>
          </span>
        )}

        <Link
          href="/driver/earnings"
          aria-current={active === 'earnings' ? 'page' : undefined}
          className={cn(tabBase, tone(active === 'earnings'))}
        >
          <Wallet className="h-5 w-5" aria-hidden="true" />
          <span>{tEarn('navEarnings')}</span>
        </Link>

        <Link
          href="/driver/kyc"
          aria-label={tKyc('navKyc')}
          aria-current={active === 'kyc' ? 'page' : undefined}
          className={cn(tabBase, tone(active === 'kyc'))}
        >
          <IdCard className="h-5 w-5" aria-hidden="true" />
          <span aria-hidden="true">{t('tabKyc')}</span>
        </Link>
      </nav>
    </div>
  );
}
