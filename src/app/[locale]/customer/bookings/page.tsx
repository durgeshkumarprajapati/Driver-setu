import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { getCurrentSession, getPortalHomePath } from '@/modules/identity';
import { CustomerShell } from '@/modules/customer/presentation/components/customer-shell';
import {
  listCustomerBookingHistory,
  parseBookingHistoryQuery,
  pickBookingHistoryParams,
} from '@/modules/booking/application/booking-history-service';
import { bookingHistoryQuerySchema } from '@/modules/booking/validation/booking-history-schema';
import { CustomerBookingsPanel } from '@/modules/booking/presentation/customer-bookings-panel';
import {
  BookingHistoryFilterBar,
  BookingHistoryPagination,
} from '@/modules/booking/presentation/booking-history-list';
import { SiteHeader } from '@/components/layouts/site-header';
import { ErrorState } from '@/components/common/error-state';

export const dynamic = 'force-dynamic';

export default async function CustomerBookingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  const rawSearch = await searchParams;
  setRequestLocale(locale);

  const session = await getCurrentSession();
  if (!session) {
    redirect({ href: '/login', locale });
  }

  const tNav = await getTranslations('nav');
  const tPortal = await getTranslations('portal');
  const tHist = await getTranslations('bookingHistory');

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

  // Invalid filters (bad date, range > 2 years, ...) fall back to the unfiltered list with a message
  const picked = pickBookingHistoryParams(rawSearch);
  const parsed = bookingHistoryQuerySchema.safeParse(picked);
  const filters = parsed.success ? parsed.data : parseBookingHistoryQuery({});
  const result = await listCustomerBookingHistory(session!.userId, filters);
  const hasActiveFilters = Boolean(
    filters.status !== 'ALL' || filters.from || filters.to || filters.q
  );

  return (
    <CustomerShell
      active="bookings"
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

        <CustomerBookingsPanel
          initialBookings={result.items}
          hasActiveFilters={hasActiveFilters}
          filters={
            <BookingHistoryFilterBar
              filters={parsed.success ? filters : { status: 'ALL' }}
              errorMessage={parsed.success ? null : tHist('invalidFilters')}
            />
          }
          footer={<BookingHistoryPagination result={result} filters={filters} />}
        />
      </main>
    </CustomerShell>
  );
}
