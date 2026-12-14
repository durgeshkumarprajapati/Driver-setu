import type { ReactNode } from 'react';
import {
  Bell,
  CalendarCheck,
  Car,
  CreditCard,
  Headset,
  LifeBuoy,
  LayoutDashboard,
  MapPin,
  Navigation,
  Plus,
  Search,
  Settings,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { getUnreadNotificationCount } from '@/modules/notifications';
import { PortalLogoutButtons } from '@/modules/identity/presentation/portal-logout-buttons';
import { CustomerPortalNav } from '@/modules/customer/presentation/components/customer-portal-nav';
import { SiteFooter } from '@/components/layouts/site-footer';
import { LocaleSwitcher } from '@/components/layouts/locale-switcher';
import { Button } from '@/components/ui/button';
import { cn } from '@/shared/utils/cn';

export type CustomerNavKey =
  | 'dashboard'
  | 'drivers'
  | 'bookings'
  | 'trips'
  | 'vehicles'
  | 'locations'
  | 'payments'
  | 'notifications'
  | 'preferences'
  | 'onboarding'
  | 'support'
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
 * Customer portal shell (Stitch customer_portal_* screens): navy sidebar, sticky top bar and the
 * portal nav strip below `lg`. Mirrors the dashboard's sidebar; only existing routes are linked.
 */
export async function CustomerShell({
  active,
  fullName,
  contactLabel,
  userId,
  children,
}: {
  active: CustomerNavKey;
  fullName: string;
  contactLabel: string;
  userId: string;
  children: ReactNode;
}) {
  const [
    tBrand,
    tNav,
    tCust,
    tBooking,
    tDisc,
    tTrip,
    tPay,
    tVeh,
    tNotif,
    tOnb,
    tHelp,
    tFeat,
    unread,
  ] = await Promise.all([
    getTranslations('brand'),
    getTranslations('nav'),
    getTranslations('customer'),
    getTranslations('booking'),
    getTranslations('discovery'),
    getTranslations('trip'),
    getTranslations('payment'),
    getTranslations('vehicle'),
    getTranslations('notifications'),
    getTranslations('onboarding'),
    getTranslations('help'),
    getTranslations('featureNav'),
    getUnreadNotificationCount(userId),
  ]);

  const items: Array<{
    key: CustomerNavKey;
    href: string;
    label: string;
    icon: LucideIcon;
    badge?: number;
  }> = [
    { key: 'dashboard', href: '/customer', label: tNav('customerPortal'), icon: LayoutDashboard },
    { key: 'drivers', href: '/drivers', label: tDisc('navFindDrivers'), icon: Search },
    {
      key: 'bookings',
      href: '/customer/bookings',
      label: tBooking('navMyBookings'),
      icon: CalendarCheck,
    },
    { key: 'trips', href: '/customer/trips', label: tTrip('navTrips'), icon: Navigation },
    { key: 'vehicles', href: '/customer/vehicles', label: tVeh('navMyVehicles'), icon: Car },
    { key: 'locations', href: '/customer/locations', label: tCust('locationsTab'), icon: MapPin },
    { key: 'payments', href: '/customer/payments', label: tPay('navPayments'), icon: CreditCard },
    {
      key: 'notifications',
      href: '/customer/notifications',
      label: tNotif('navNotifications'),
      icon: Bell,
      badge: unread > 0 ? unread : undefined,
    },
    {
      key: 'preferences',
      href: '/customer/preferences',
      label: tCust('preferencesTab'),
      icon: Settings,
    },
    {
      key: 'onboarding',
      href: '/customer/onboarding',
      label: tOnb('navOnboarding'),
      icon: Sparkles,
    },
    { key: 'support', href: '/customer/support', label: tFeat('navSupport'), icon: Headset },
    { key: 'help', href: '/customer/help', label: tHelp('navHelp'), icon: LifeBuoy },
  ];

  return (
    <div className="min-h-screen bg-background text-foreground flex">
      <aside className="hidden lg:flex flex-col w-64 shrink-0 bg-primary text-primary-foreground h-screen sticky top-0 border-e border-primary-foreground/15">
        <div className="h-16 px-6 flex items-center gap-2.5 border-b border-primary-foreground/15 shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/icons/driversetu_pwa_icon_svg.svg"
            alt=""
            width={32}
            height={32}
            className="h-8 w-8 rounded-lg shrink-0"
          />
          <span className="font-heading text-lg font-bold tracking-tight">{tBrand('name')}</span>
        </div>

        <nav
          aria-label={tNav('customerPortal')}
          className="flex-1 overflow-y-auto px-2.5 py-4 flex flex-col gap-1"
        >
          {items.map(({ key, href, label, icon: Icon, badge }) => (
            <Link
              key={key}
              href={href}
              aria-current={active === key ? 'page' : undefined}
              className={cn(
                'flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors',
                active === key
                  ? 'bg-primary-foreground/15 text-accent'
                  : 'text-primary-foreground/85 hover:bg-primary-foreground/10 hover:text-primary-foreground'
              )}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{label}</span>
              </span>
              {badge ? (
                <span className="px-2 py-0.5 rounded-full bg-accent text-primary text-xs font-bold tabular-nums">
                  {badge}
                </span>
              ) : null}
            </Link>
          ))}
        </nav>

        <div className="p-4 border-t border-primary-foreground/15 flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-accent text-primary font-heading font-bold flex items-center justify-center shrink-0">
            {initials(fullName)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold truncate">{fullName}</p>
            <p className="text-xs text-primary-foreground/70 truncate tabular-nums">
              {contactLabel}
            </p>
          </div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 min-h-16 py-2 lg:py-0 bg-surface-white border-b border-border px-4 lg:px-8 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <Link href="/" className="lg:hidden font-heading text-lg font-bold text-primary">
            {tBrand('name')}
          </Link>
          <span className="hidden lg:inline text-sm font-medium text-muted-foreground truncate">
            {tBrand('name')}
          </span>
          <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3 min-w-0 max-w-full">
            <LocaleSwitcher />
            <Button asChild size="sm">
              <Link href="/drivers">
                <Plus className="h-4 w-4 me-1" aria-hidden="true" />
                <span>{tBooking('bookDriverBtn')}</span>
              </Link>
            </Button>
            <PortalLogoutButtons loginPath="/login" />
          </div>
        </header>

        <div className="lg:hidden px-4 pt-4">
          <CustomerPortalNav />
        </div>

        <div className="flex-1 min-w-0">{children}</div>
        <SiteFooter audience="customer" className="pb-8" />
      </div>
    </div>
  );
}
