import { setRequestLocale } from 'next-intl/server';
import { getCurrentSession, redirectAuthenticatedToDashboard } from '@/modules/identity';
import { searchEligibleDrivers } from '@/modules/discovery';
import { DriverDiscoveryPanel } from '@/modules/discovery/presentation/driver-discovery-panel';
import { CustomerShell } from '@/modules/customer/presentation/components/customer-shell';
import { SiteFooter } from '@/components/layouts/site-footer';
import { SiteHeader } from '@/components/layouts/site-header';

export const dynamic = 'force-dynamic';

export default async function DriversDiscoveryPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const session = await getCurrentSession();
  if (session && !session.roles.includes('CUSTOMER')) {
    await redirectAuthenticatedToDashboard(locale);
  }

  const initial = await searchEligibleDrivers({ page: 1, pageSize: 12 });

  if (session?.roles.includes('CUSTOMER')) {
    return (
      <CustomerShell
        active="drivers"
        fullName={session.fullName}
        contactLabel={session.mobileNumber ?? session.email ?? ''}
        userId={session.userId}
      >
        <main className="mx-auto w-full max-w-6xl px-4 py-6 lg:px-8">
          <DriverDiscoveryPanel initialDrivers={initial.drivers} />
        </main>
      </CustomerShell>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        <DriverDiscoveryPanel initialDrivers={initial.drivers} />
      </main>
      <SiteFooter audience="public" />
    </div>
  );
}
