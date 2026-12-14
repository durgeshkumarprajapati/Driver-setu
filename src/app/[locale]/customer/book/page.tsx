import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { getCurrentSession, getPortalHomePath } from '@/modules/identity';
import { CustomerShell } from '@/modules/customer/presentation/components/customer-shell';
import { listCustomerSavedLocations } from '@/modules/customer';
import { getPaymentClientConfig } from '@/modules/payment';
import { listCustomerVehicles } from '@/modules/vehicle';
import { prisma } from '@/shared/database/prisma';
import { getAdminPricingConfig } from '@/modules/administration';
import { getEligibleDriverProfile } from '@/modules/discovery';
import { CreateBookingForm } from '@/modules/booking/presentation/create-booking-form';
import { SiteHeader } from '@/components/layouts/site-header';
import { ErrorState } from '@/components/common/error-state';

export const dynamic = 'force-dynamic';

export default async function CustomerBookPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ driverId?: string }>;
}) {
  const { locale } = await params;
  const { driverId } = await searchParams;
  setRequestLocale(locale);

  const session = await getCurrentSession();
  if (!session) {
    redirect({ href: '/login', locale });
  }

  const tPortal = await getTranslations('portal');
  if (!session!.roles.includes('CUSTOMER')) {
    return (
      <div className="min-h-screen flex flex-col">
        <SiteHeader portalHref={getPortalHomePath(session!.roles)} />
        <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12">
          <ErrorState
            title={tPortal('unauthorizedTitle')}
            description={tPortal('unauthorizedDesc')}
          />
        </main>
      </div>
    );
  }

  if (!driverId) {
    redirect({ href: '/drivers', locale });
  }

  let driver;
  try {
    driver = await getEligibleDriverProfile(driverId!);
  } catch {
    notFound();
  }

  const [savedLocations, pricing, vehicles, ratingAgg] = await Promise.all([
    listCustomerSavedLocations(session!.userId),
    getAdminPricingConfig(),
    listCustomerVehicles(session!.userId),
    prisma.tripReview.aggregate({
      where: { driverProfileId: driver.driverProfileId, moderationStatus: 'PUBLISHED' },
      _avg: { rating: true },
      _count: { _all: true },
    }),
  ]);

  return (
    <CustomerShell
      active="drivers"
      fullName={session!.fullName}
      contactLabel={session!.mobileNumber ?? session!.email ?? ''}
      userId={session!.userId}
    >
      <main className="mx-auto w-full max-w-6xl px-4 py-6 lg:px-8 space-y-6">
        <CreateBookingForm
          driver={driver}
          savedLocations={savedLocations}
          hourlyBasePaise={pricing.cityHourlyBasePaise}
          isDemoPricing={pricing.isDemoData}
          vehicles={vehicles}
          onlinePrepay={getPaymentClientConfig().onlineAvailable}
          rating={{
            average: ratingAgg._avg.rating === null ? null : ratingAgg._avg.rating.toFixed(1),
            count: ratingAgg._count._all,
          }}
        />
      </main>
    </CustomerShell>
  );
}
