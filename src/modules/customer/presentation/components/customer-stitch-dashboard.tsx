'use client';

import { RoadCar } from '@/components/common/road-car';
import { SERVICE_AREA } from '@/config/service-area';
import { useState, type ReactNode } from 'react';
import {
  Bell,
  CalendarCheck,
  Car,
  CreditCard,
  LayoutDashboard,
  MapPin,
  Navigation,
  Plus,
  Search,
  Settings,
  Sparkles,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import type { BookingDto } from '@/modules/booking/domain/booking-rules';
import type { CustomerProfileDto } from '@/modules/customer/domain/customer-profile';
import type { SavedLocationDto } from '@/modules/customer/domain/saved-location';
import type { TripDto } from '@/modules/trip/domain/trip-transition';
import type { CustomerVehicleDto } from '@/modules/vehicle/domain/vehicle-rules';
import { PortalLogoutButtons } from '@/modules/identity/presentation/portal-logout-buttons';
import { CustomerPortalNav } from '@/modules/customer/presentation/components/customer-portal-nav';
import { LocaleSwitcher } from '@/components/layouts/locale-switcher';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/shared/utils/cn';

interface CustomerStitchDashboardProps {
  fullName: string;
  contactLabel: string;
  profile: CustomerProfileDto;
  bookings: BookingDto[];
  trips: TripDto[];
  vehicles: CustomerVehicleDto[];
  savedLocations: SavedLocationDto[];
  unreadNotifications: number;
  profileSlot: ReactNode;
  googleLinkSlot: ReactNode;
  footerSlot?: ReactNode;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'DS';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

export function CustomerStitchDashboard({
  fullName,
  contactLabel,
  profile,
  bookings,
  trips,
  vehicles,
  savedLocations,
  unreadNotifications,
  profileSlot,
  googleLinkSlot,
  footerSlot,
}: CustomerStitchDashboardProps) {
  const router = useRouter();
  const tBrand = useTranslations('brand');
  const tNav = useTranslations('nav');
  const tCust = useTranslations('customer');
  const tBooking = useTranslations('booking');
  const tDisc = useTranslations('discovery');
  const tTrip = useTranslations('trip');
  const tPay = useTranslations('payment');
  const tVeh = useTranslations('vehicle');
  const tNotif = useTranslations('notifications');
  const tOnb = useTranslations('onboarding');

  const firstName = fullName.trim().split(/\s+/)[0] ?? fullName;
  const homeLocation = savedLocations.find((l) => l.isDefault) ?? savedLocations[0];
  const locationLabel = homeLocation
    ? [homeLocation.city, homeLocation.area].filter(Boolean).join(' · ')
    : (profile.defaultCity ?? '');

  const [bookingTab, setBookingTab] = useState<'upcoming' | 'previous'>('upcoming');
  const pickupCity = SERVICE_AREA.city;
  const [bookingType, setBookingType] = useState('HOURLY');

  const activeTrip = trips.find(
    (tr) =>
      tr.status === 'ACCEPTED_PENDING_START' ||
      tr.status === 'DRIVER_EN_ROUTE' ||
      tr.status === 'DRIVER_ARRIVED' ||
      tr.status === 'TRIP_IN_PROGRESS'
  );

  const upcomingBookings = bookings.filter(
    (b) => b.status === 'REQUESTED' || b.status === 'ACCEPTED'
  );
  const previousBookings = bookings.filter(
    (b) => b.status === 'REJECTED' || b.status === 'CANCELLED'
  );
  const displayedBookings = bookingTab === 'upcoming' ? upcomingBookings : previousBookings;

  const sidebarItems = [
    { href: '/customer', label: tCust('navDashboard'), icon: LayoutDashboard, active: true },
    { href: '/drivers', label: tDisc('navFindDrivers'), icon: Search, active: false },
    {
      href: '/customer/bookings',
      label: tBooking('navMyBookings'),
      icon: CalendarCheck,
      active: false,
    },
    { href: '/customer/trips', label: tTrip('navTrips'), icon: Navigation, active: false },
    { href: '/customer/vehicles', label: tVeh('navMyVehicles'), icon: Car, active: false },
    { href: '/customer/locations', label: tCust('locationsTab'), icon: MapPin, active: false },
    { href: '/customer/payments', label: tPay('navPayments'), icon: CreditCard, active: false },
    {
      href: '/customer/notifications',
      label: tNotif('navNotifications'),
      icon: Bell,
      active: false,
      badge: unreadNotifications > 0 ? unreadNotifications : null,
    },
    {
      href: '/customer/preferences',
      label: tCust('preferencesTab'),
      icon: Settings,
      active: false,
    },
    { href: '/customer/onboarding', label: tOnb('navOnboarding'), icon: Sparkles, active: false },
  ];

  function handleQuickBook(e: React.FormEvent) {
    e.preventDefault();
    const params = new URLSearchParams();
    if (pickupCity.trim()) params.set('city', pickupCity.trim());
    if (bookingType) params.set('bookingType', bookingType);
    router.push(`/drivers?${params.toString()}`);
  }

  return (
    <div className="min-h-screen bg-background text-foreground flex">
      {/* Desktop Left Navy Sidebar (Stitch customer_portal_dashboard) */}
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
          <span className="font-heading text-lg font-bold tracking-tight text-primary-foreground">
            {tBrand('name')}
          </span>
        </div>

        <nav
          aria-label="Customer Portal Navigation"
          className="flex-1 overflow-y-auto px-2.5 py-4 flex flex-col gap-1"
        >
          {sidebarItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors',
                  item.active
                    ? 'bg-primary-foreground/15 text-accent'
                    : 'text-primary-foreground/85 hover:bg-primary-foreground/10 hover:text-primary-foreground'
                )}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge ? (
                  <span className="px-2 py-0.5 rounded-full bg-accent text-primary text-xs font-bold tabular-nums">
                    {item.badge}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-primary-foreground/15 space-y-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-accent text-primary font-heading font-bold flex items-center justify-center shrink-0">
              {getInitials(fullName)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-primary-foreground truncate">{fullName}</p>
              <p className="text-xs text-primary-foreground/70 truncate tabular-nums">
                {contactLabel}
              </p>
            </div>
          </div>
          <PortalLogoutButtons loginPath="/login" tone="onDark" />
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Sticky Top App Bar */}
        <header className="sticky top-0 z-30 min-h-16 py-2 lg:py-0 bg-surface-white border-b border-border px-4 lg:px-8 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="lg:hidden flex items-center gap-2 font-heading text-lg font-bold text-primary shrink-0"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/icons/driversetu_pwa_icon_svg.svg"
                alt=""
                width={28}
                height={28}
                className="h-7 w-7 rounded-md shrink-0"
              />
              <span>{tBrand('name')}</span>
            </Link>
            {locationLabel ? (
              <span className="hidden lg:inline text-sm font-medium text-muted-foreground truncate">
                {locationLabel}
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3 min-w-0 max-w-full">
            <LocaleSwitcher />

            <Link
              href="/customer/notifications"
              aria-label={tNotif('navNotifications')}
              className="relative inline-flex items-center justify-center w-9 h-9 rounded-lg bg-surface-white text-foreground border border-border hover:border-primary transition-colors"
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              {unreadNotifications > 0 ? (
                <span className="absolute top-1.5 end-1.5 w-2 h-2 rounded-full bg-accent" />
              ) : null}
            </Link>

            <Button asChild size="sm">
              <Link href="/drivers">
                <Plus className="h-4 w-4 me-1" aria-hidden="true" />
                <span>{tBooking('bookDriverBtn')}</span>
              </Link>
            </Button>

            {/* Sidebar (with sign-out) is hidden below lg, so keep sign-out reachable here */}
            <div className="lg:hidden">
              <PortalLogoutButtons loginPath="/login" />
            </div>
          </div>
        </header>

        {/* Dashboard Content */}
        <main className="flex-1 p-4 lg:p-8 max-w-6xl w-full mx-auto flex flex-col gap-6">
          {/* Mobile/Tablet Portal Nav fallback */}
          <div className="lg:hidden">
            <CustomerPortalNav />
          </div>

          <RoadCar tone="onLight" className="-mb-2" />

          {/* Greeting */}
          <div className="flex flex-col gap-1">
            <h1 className="font-heading text-2xl lg:text-3xl font-bold text-primary text-balance">
              {tCust('greetingTitle', { name: firstName })}
            </h1>
            <p className="text-sm text-muted-foreground text-pretty">
              {tCust('greetingSummary', {
                active: activeTrip ? 1 : 0,
                upcoming: upcomingBookings.length,
              })}
            </p>
          </div>

          {/* Active Trip / Booking Highlight Card (#102746 Midnight Navy) */}
          <section
            aria-label="Active Booking"
            className="bg-primary text-primary-foreground rounded-xl border border-primary-foreground/15 p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6 shadow-sm"
          >
            {activeTrip ? (
              <>
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-accent text-primary text-xs font-semibold leading-none">
                      {activeTrip.status.replaceAll('_', ' ')}
                    </span>
                    <span className="font-mono text-xs text-primary-foreground/80 tabular-nums">
                      {activeTrip.bookingRef}
                    </span>
                  </div>
                  <h2 className="font-heading text-xl font-bold text-primary-foreground">
                    {activeTrip.driverDisplayName}
                  </h2>
                  <p className="text-sm text-primary-foreground/80">
                    {activeTrip.pickupAddressText} · {activeTrip.pickupCity}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    asChild
                    className="bg-accent text-primary hover:bg-accent/90 font-semibold"
                  >
                    <Link href={`/customer/trips/${activeTrip.id}`}>{tTrip('navTrips')}</Link>
                  </Button>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-1.5">
                  <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-accent text-primary text-xs font-semibold leading-none">
                    {tNav('customerPortal')}
                  </span>
                  <h2 className="font-heading text-xl font-bold text-primary-foreground">
                    {tDisc('navFindDrivers')}
                  </h2>
                  <p className="text-sm text-primary-foreground/80">
                    {vehicles.length} {tVeh('navMyVehicles')} · {savedLocations.length}{' '}
                    {tCust('locationsTab')}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    asChild
                    className="bg-accent text-primary hover:bg-accent/90 font-semibold"
                  >
                    <Link href="/drivers">{tDisc('navFindDrivers')}</Link>
                  </Button>
                  <Button
                    asChild
                    variant="outline"
                    className="border-primary-foreground/30 bg-transparent text-primary-foreground hover:bg-primary-foreground/10"
                  >
                    <Link href="/customer/bookings">{tBooking('navMyBookings')}</Link>
                  </Button>
                </div>
              </>
            )}
          </section>

          {/* Quick Booking Widget */}
          <section className="bg-surface-white rounded-xl border border-border p-6 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-heading text-lg font-bold text-primary">
                {tCust('quickBookTitle')}
              </h2>
              <Link href="/calculator" className="text-xs font-medium text-primary hover:underline">
                {tNav('calculator') ?? 'Fare Calculator'}
              </Link>
            </div>

            <form
              onSubmit={handleQuickBook}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end"
            >
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-muted-foreground">
                  {tBooking('pickupCityLabel') ?? 'Pickup City'}
                </span>
                <input
                  type="text"
                  value={pickupCity}
                  readOnly
                  className="w-full h-10 px-3 rounded-lg bg-background text-foreground border border-border text-sm"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-muted-foreground">
                  {tVeh('navMyVehicles')}
                </span>
                <select className="w-full h-10 px-3 rounded-lg bg-background text-foreground border border-border text-sm">
                  {vehicles.length > 0 ? (
                    vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.makeModel} ({v.registrationNumber})
                      </option>
                    ))
                  ) : (
                    <option value="">{tVeh('navMyVehicles')}</option>
                  )}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-muted-foreground">
                  {tBooking('bookingTypeLabel') ?? 'Service Type'}
                </span>
                <select
                  value={bookingType}
                  onChange={(e) => setBookingType(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-background text-foreground border border-border text-sm"
                >
                  <option value="HOURLY">Hourly</option>
                  <option value="HALF_DAY">Half Day</option>
                  <option value="FULL_DAY">Full Day</option>
                  <option value="OUTSTATION">Outstation</option>
                </select>
              </label>

              <Button type="submit" className="w-full h-10">
                {tDisc('navFindDrivers')}
              </Button>
            </form>
          </section>

          {/* Two-Column Main Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left 7 Columns: Bookings & Saved Vehicles/Addresses Summary */}
            <div className="lg:col-span-7 space-y-6">
              <div className="bg-surface-white rounded-xl border border-border p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-heading text-lg font-bold text-primary">
                    {tBooking('navMyBookings')}
                  </h2>
                  <div className="flex items-center gap-1 bg-background p-1 rounded-lg border border-border">
                    <button
                      type="button"
                      onClick={() => setBookingTab('upcoming')}
                      className={cn(
                        'px-3 py-1 rounded text-xs font-semibold transition-colors',
                        bookingTab === 'upcoming'
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      Upcoming ({upcomingBookings.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setBookingTab('previous')}
                      className={cn(
                        'px-3 py-1 rounded text-xs font-semibold transition-colors',
                        bookingTab === 'previous'
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      Previous ({previousBookings.length})
                    </button>
                  </div>
                </div>

                {displayedBookings.length === 0 ? (
                  <div className="py-8 text-center space-y-3">
                    <p className="text-sm text-muted-foreground">{tBooking('emptyBookings')}</p>
                    <Button asChild size="sm" variant="outline">
                      <Link href="/drivers">{tDisc('navFindDrivers')}</Link>
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {displayedBookings.slice(0, 4).map((b) => (
                      <article
                        key={b.id}
                        className="p-4 rounded-lg bg-background border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-primary tabular-nums">
                              {b.bookingRef}
                            </span>
                            <Badge variant={b.status === 'ACCEPTED' ? 'success' : 'gold'}>
                              {b.status}
                            </Badge>
                          </div>
                          <p className="text-sm font-semibold text-foreground">
                            {b.driverDisplayName} · {b.pickupCity}
                          </p>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            {new Date(b.scheduledStartAt).toLocaleString('en-IN')} ·{' '}
                            {b.durationHours}h
                          </p>
                        </div>
                        <Button asChild size="sm" variant="outline">
                          <Link href="/customer/bookings">{tBooking('navMyBookings')}</Link>
                        </Button>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right 5 Columns: Saved vehicles & addresses (Stitch customer_portal_dashboard) */}
            <div className="lg:col-span-5 space-y-6">
              <section className="bg-surface-white rounded-xl border border-border p-6 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-heading text-lg font-bold text-primary">
                    {tVeh('navMyVehicles')}
                  </h2>
                  <Link
                    href="/customer/vehicles"
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    + {tVeh('addVehicle')}
                  </Link>
                </div>
                {vehicles.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{tVeh('emptyTitle')}</p>
                ) : (
                  <ul className="space-y-2">
                    {vehicles.slice(0, 3).map((v) => (
                      <li
                        key={v.id}
                        className="rounded-lg border border-border bg-background px-3 py-2.5 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-primary truncate">
                            {v.makeModel}
                          </p>
                          <p className="font-mono text-xs text-muted-foreground tabular-nums break-words">
                            {v.registrationNumber} · {v.transmission} · {v.fuelType}
                          </p>
                        </div>
                        {v.isDefault ? (
                          <Badge variant="gold" className="shrink-0">
                            {tVeh('defaultBadge')}
                          </Badge>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="bg-surface-white rounded-xl border border-border p-6 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-heading text-lg font-bold text-primary">
                    {tCust('locationsTab')}
                  </h2>
                  <Link
                    href="/customer/locations"
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    {tCust('manageLink')}
                  </Link>
                </div>
                {savedLocations.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{tCust('noAddresses')}</p>
                ) : (
                  <ul className="space-y-2">
                    {savedLocations.slice(0, 3).map((l) => (
                      <li
                        key={l.id}
                        className="rounded-lg border border-border bg-background px-3 py-2.5 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-primary truncate">
                            {l.customLabel ?? l.label}
                          </p>
                          <p className="text-xs text-muted-foreground break-words">
                            {l.addressLine1}, {l.city}
                          </p>
                        </div>
                        {l.isDefault ? (
                          <Badge variant="gold" className="shrink-0">
                            {tVeh('defaultBadge')}
                          </Badge>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>

          {/* Account: profile + Google linking, full width so forms are not cramped */}
          <section
            aria-label={tCust('accountSection')}
            className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start"
          >
            <div>{profileSlot}</div>
            <div>{googleLinkSlot}</div>
          </section>
        </main>
        {footerSlot}
      </div>
    </div>
  );
}
