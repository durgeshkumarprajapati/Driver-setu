import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { listCustomerBookings } from '@/modules/booking';
import { getCustomerProfile, listCustomerSavedLocations } from '@/modules/customer';
import { CustomerProfilePanel } from '@/modules/customer/presentation/components/customer-profile-panel';
import { CustomerStitchDashboard } from '@/modules/customer/presentation/components/customer-stitch-dashboard';
import { getCurrentSession, getLinkedGoogleAccount } from '@/modules/identity';
import { GoogleAccountLinkCard } from '@/modules/identity/presentation/google-account-link-card';
import { getUnreadNotificationCount } from '@/modules/notifications';
import { listCustomerTrips } from '@/modules/trip';
import { listCustomerVehicles } from '@/modules/vehicle';
import { SiteFooter } from '@/components/layouts/site-footer';
import { SiteHeader } from '@/components/layouts/site-header';
import { ErrorState } from '@/components/common/error-state';

export const dynamic = 'force-dynamic';

export default async function CustomerPortalPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ googleLinked?: string }>;
}) {
  const { locale } = await params;
  const { googleLinked } = await searchParams;
  setRequestLocale(locale);

  const session = await getCurrentSession();
  if (!session) {
    redirect({ href: '/login', locale });
  }

  const tPortal = await getTranslations('portal');

  if (!session!.roles.includes('CUSTOMER')) {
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

  const [profile, googleLink, bookings, trips, vehicles, savedLocations, unreadNotifications] =
    await Promise.all([
      getCustomerProfile(session!.userId),
      getLinkedGoogleAccount(session!.userId),
      listCustomerBookings(session!.userId),
      listCustomerTrips(session!.userId),
      listCustomerVehicles(session!.userId),
      listCustomerSavedLocations(session!.userId),
      getUnreadNotificationCount(session!.userId),
    ]);

  return (
    <CustomerStitchDashboard
      fullName={session!.fullName}
      contactLabel={session!.mobileNumber ?? session!.email ?? ''}
      profile={profile}
      bookings={bookings}
      trips={trips}
      vehicles={vehicles}
      savedLocations={savedLocations}
      unreadNotifications={unreadNotifications}
      profileSlot={<CustomerProfilePanel initialProfile={profile} />}
      footerSlot={<SiteFooter audience="customer" className="pb-8" />}
      googleLinkSlot={
        <GoogleAccountLinkCard
          initialLinked={googleLink.linked}
          initialProviderEmail={googleLink.providerEmail}
          linkedSuccessParam={googleLinked === '1'}
        />
      }
    />
  );
}
