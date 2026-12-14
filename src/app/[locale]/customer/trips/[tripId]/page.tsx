import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { getCurrentSession, getPortalHomePath } from '@/modules/identity';
import { getTripDetailForCustomer } from '@/modules/trip';
import { CustomerTripDetailPanel } from '@/modules/trip/presentation/customer-trip-detail-panel';
import { TripDisputeReviewPanel } from '@/modules/disputes/presentation/trip-dispute-review-panel';
import { CustomerShell } from '@/modules/customer/presentation/components/customer-shell';
import { CustomerTrackDriverCard } from '@/modules/tracking/presentation/customer-track-driver-card';
import { BookingChat } from '@/modules/chat/presentation/booking-chat';
import { SiteHeader } from '@/components/layouts/site-header';
import { ErrorState } from '@/components/common/error-state';

export const dynamic = 'force-dynamic';

export default async function CustomerTripDetailPage({
  params,
}: {
  params: Promise<{ locale: string; tripId: string }>;
}) {
  const { locale, tripId } = await params;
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

  let trip;
  try {
    trip = await getTripDetailForCustomer(tripId, session!.userId);
  } catch {
    notFound();
  }

  return (
    <CustomerShell
      active="trips"
      fullName={session!.fullName}
      contactLabel={session!.mobileNumber ?? session!.email ?? ''}
      userId={session!.userId}
    >
      <main className="mx-auto w-full max-w-5xl px-4 py-6 lg:px-8 space-y-6">
        <CustomerTripDetailPanel initialTrip={trip} />
        {trip.status !== 'TRIP_COMPLETED' ? <CustomerTrackDriverCard tripId={trip.id} /> : null}
        <BookingChat bookingId={trip.bookingId} viewerRole="CUSTOMER" />
        <TripDisputeReviewPanel
          tripId={trip.id}
          isCompleted={trip.status === 'TRIP_COMPLETED'}
          canReview={true}
        />
      </main>
    </CustomerShell>
  );
}
