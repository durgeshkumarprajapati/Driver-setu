'use client';

import {
  Headset,
  LifeBuoy,
  Bell,
  CalendarCheck,
  Car,
  CreditCard,
  MapPin,
  Navigation,
  Search,
  Settings,
  Sparkles,
  User,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import { cn } from '@/shared/utils/cn';

export function CustomerPortalNav() {
  const t = useTranslations('customer');
  const tBooking = useTranslations('booking');
  const tDisc = useTranslations('discovery');
  const tTrip = useTranslations('trip');
  const tPay = useTranslations('payment');
  const tVeh = useTranslations('vehicle');
  const tNotif = useTranslations('notifications');
  const tOnb = useTranslations('onboarding');
  const tHelp = useTranslations('help');
  const tFeat = useTranslations('featureNav');
  const pathname = usePathname();

  const items = [
    { href: '/customer', label: t('profileTab'), icon: User, active: pathname === '/customer' },
    {
      href: '/drivers',
      label: tDisc('navFindDrivers'),
      icon: Search,
      active: pathname.startsWith('/drivers'),
    },
    {
      href: '/customer/bookings',
      label: tBooking('navMyBookings'),
      icon: CalendarCheck,
      active: pathname.startsWith('/customer/bookings'),
    },
    {
      href: '/customer/trips',
      label: tTrip('navTrips'),
      icon: Navigation,
      active: pathname.startsWith('/customer/trips'),
    },
    {
      href: '/customer/payments',
      label: tPay('navPayments'),
      icon: CreditCard,
      active: pathname.startsWith('/customer/payments'),
    },
    {
      href: '/customer/vehicles',
      label: tVeh('navMyVehicles'),
      icon: Car,
      active: pathname.startsWith('/customer/vehicles'),
    },
    {
      href: '/customer/locations',
      label: t('locationsTab'),
      icon: MapPin,
      active: pathname === '/customer/locations',
    },
    {
      href: '/customer/preferences',
      label: t('preferencesTab'),
      icon: Settings,
      active: pathname === '/customer/preferences',
    },
    {
      href: '/customer/notifications',
      label: tNotif('navNotifications'),
      icon: Bell,
      active: pathname.startsWith('/customer/notifications'),
    },
    {
      href: '/customer/onboarding',
      label: tOnb('navOnboarding'),
      icon: Sparkles,
      active: pathname.startsWith('/customer/onboarding'),
    },
    {
      href: '/customer/support',
      label: tFeat('navSupport'),
      icon: Headset,
      active: pathname.startsWith('/customer/support'),
    },
    {
      href: '/customer/help',
      label: tHelp('navHelp'),
      icon: LifeBuoy,
      active: pathname.startsWith('/customer/help'),
    },
  ];

  return (
    <nav
      aria-label="Customer portal sections"
      className="flex flex-wrap gap-2 border-b border-border pb-3"
    >
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              'inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors',
              item.active
                ? 'bg-primary text-primary-foreground'
                : 'bg-surface-white text-foreground border border-border hover:bg-muted'
            )}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
