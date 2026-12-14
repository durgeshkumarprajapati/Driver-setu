import { ArrowLeft } from 'lucide-react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentSession } from '@/modules/identity';
import { getTripPaymentForDriver } from '@/modules/payment';
import { DriverCashCard } from '@/modules/payment/presentation/driver-cash-card';
import { getTripDetailForDriver } from '@/modules/trip';
import { DriverShell } from '@/modules/driver/presentation/driver-shell';
import { DriverTripDetailPanel } from '@/modules/trip/presentation/driver-trip-detail-panel';
import { TripDisputeReviewPanel } from '@/modules/disputes/presentation/trip-dispute-review-panel';
import { DriverLocationPanel } from '@/modules/tracking/presentation/driver-location-panel';
import { BookingChat } from '@/modules/chat/presentation/booking-chat';
import { SiteHeader } from '@/components/layouts/site-header';
import { ErrorState } from '@/components/common/error-state';

export const dynamic = 'force-dynamic';

export default async function DriverTripDetailPage({
  params,
}: {
  params: Promise<{ locale: string; tripId: string }>;
}) {
  const { locale, tripId } = await params;
  setRequestLocale(locale);

  const session = await getCurrentSession();
  if (!session) {
    redirect({ href: '/driver/login', locale });
  }

  const [tPortal, tDash] = await Promise.all([
    getTranslations('portal'),
    getTranslations('driverDash'),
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

  let trip;
  try {
    trip = await getTripDetailForDriver(tripId, session!.userId);
  } catch {
    notFound();
  }

  const payment =
    trip.status === 'TRIP_COMPLETED'
      ? await getTripPaymentForDriver(trip.id, session!.userId)
      : null;

  const header = (
    <>
      <Link href="/driver" className="inline-flex items-center gap-1.5 text-sm font-semibold">
        <ArrowLeft className="h-5 w-5 rtl:rotate-180" aria-hidden="true" />
        <span>{tDash('activeTripTitle')}</span>
      </Link>
      <span className="font-mono text-xs text-accent tabular-nums">ID: {trip.bookingRef}</span>
    </>
  );

  return (
    <DriverShell
      header={header}
      active="active"
      activeTripId={trip.status !== 'TRIP_COMPLETED' ? trip.id : null}
    >
      <DriverTripDetailPanel initialTrip={trip} />
      {trip.status !== 'TRIP_COMPLETED' ? (
        <DriverLocationPanel tripId={trip.id} initialStatus={trip.status} />
      ) : null}
      <BookingChat bookingId={trip.bookingId} viewerRole="DRIVER" />
      {trip.status === 'TRIP_COMPLETED' ? (
        <DriverCashCard tripId={trip.id} customerName={trip.customerName} payment={payment} />
      ) : null}
      <TripDisputeReviewPanel
        tripId={trip.id}
        isCompleted={trip.status === 'TRIP_COMPLETED'}
        canReview={false}
      />
    </DriverShell>
  );
}
