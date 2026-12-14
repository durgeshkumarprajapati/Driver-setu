import { Calendar, MapPin } from 'lucide-react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentSession, getPortalHomePath } from '@/modules/identity';
import { CustomerShell } from '@/modules/customer/presentation/components/customer-shell';
import { listCustomerTrips } from '@/modules/trip';
import { SiteHeader } from '@/components/layouts/site-header';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export const dynamic = 'force-dynamic';

export default async function CustomerTripsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const session = await getCurrentSession();
  if (!session) {
    redirect({ href: '/login', locale });
  }

  const tNav = await getTranslations('nav');
  const tPortal = await getTranslations('portal');
  const tTrip = await getTranslations('trip');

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

  const trips = await listCustomerTrips(session!.userId);

  return (
    <CustomerShell
      active="trips"
      fullName={session!.fullName}
      contactLabel={session!.mobileNumber ?? session!.email ?? ''}
      userId={session!.userId}
    >
      <main className="mx-auto w-full max-w-6xl px-4 py-6 lg:px-8 space-y-6">
        <div>
          <h1 className="font-heading text-2xl font-bold text-primary">{tNav('customerPortal')}</h1>
          <p className="text-sm text-muted-foreground">
            {tPortal('welcomeUser')}:{' '}
            <span className="font-semibold text-foreground">{session!.fullName}</span>
          </p>
        </div>

        <div>
          <h2 className="font-heading text-xl font-semibold text-primary">
            {tTrip('customerTripsTitle')}
          </h2>
          <p className="text-sm text-muted-foreground">{tTrip('customerTripsDesc')}</p>
        </div>

        {trips.length === 0 ? (
          <EmptyState title={tTrip('noTripsTitle')} description={tTrip('noTripsDesc')} />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {trips.map((trip) => (
              <Card key={trip.id}>
                <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
                  <div>
                    <CardTitle className="text-base">{trip.driverDisplayName}</CardTitle>
                    <CardDescription className="font-mono text-xs tabular-nums mt-1">
                      ID: {trip.bookingRef}
                    </CardDescription>
                  </div>
                  <Badge variant={trip.status === 'TRIP_COMPLETED' ? 'success' : 'gold'}>
                    {trip.status}
                  </Badge>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <MapPin className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    <span>
                      {trip.pickupAddressText}, {trip.pickupCity}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{new Date(trip.scheduledStartAt).toLocaleString()}</span>
                  </div>
                  <Button asChild size="sm">
                    <Link href={`/customer/trips/${trip.id}`}>{tTrip('viewTrip')}</Link>
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </main>
    </CustomerShell>
  );
}
