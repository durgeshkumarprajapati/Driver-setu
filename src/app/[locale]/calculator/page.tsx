import { setRequestLocale } from 'next-intl/server';
import { getAdminPricingConfig } from '@/modules/administration';
import { getCurrentSession, redirectAuthenticatedToDashboard } from '@/modules/identity';
import { CustomerShell } from '@/modules/customer/presentation/components/customer-shell';
import { FareCommissionCalculator } from '@/modules/payment/presentation/fare-commission-calculator';
import { SiteFooter } from '@/components/layouts/site-footer';
import { SiteHeader } from '@/components/layouts/site-header';

export const dynamic = 'force-dynamic';

export default async function FareCalculatorPage({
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

  const pricing = await getAdminPricingConfig();

  if (session?.roles.includes('CUSTOMER')) {
    return (
      <CustomerShell
        active="dashboard"
        fullName={session.fullName}
        contactLabel={session.mobileNumber ?? session.email ?? ''}
        userId={session.userId}
      >
        <main className="mx-auto w-full max-w-4xl px-4 py-8 lg:px-8">
          <FareCommissionCalculator
            hourlyBasePaise={pricing.cityHourlyBasePaise}
            commissionBps={pricing.platformCommissionBps}
            isDemoData={pricing.isDemoData}
          />
        </main>
      </CustomerShell>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-10 sm:px-6 lg:px-8">
        <FareCommissionCalculator
          hourlyBasePaise={pricing.cityHourlyBasePaise}
          commissionBps={pricing.platformCommissionBps}
          isDemoData={pricing.isDemoData}
        />
      </main>
      <SiteFooter audience="public" />
    </div>
  );
}
