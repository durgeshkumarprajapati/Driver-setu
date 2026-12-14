import { ShieldCheck } from 'lucide-react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentSession } from '@/modules/identity';
import { listCustomerPayments } from '@/modules/payment';
import { summarizeRefunds } from '@/modules/payment/domain/refund-tracking';
import { listCustomerRefunds } from '@/modules/payment/infrastructure/refund-tracking-repository';
import { RefundList } from '@/modules/payment/presentation/refund-list';
import { CustomerPaymentsPanel } from '@/modules/payment/presentation/customer-payments-panel';
import { CustomerShell } from '@/modules/customer/presentation/components/customer-shell';
import { SiteHeader } from '@/components/layouts/site-header';
import { ErrorState } from '@/components/common/error-state';
import { cn } from '@/shared/utils/cn';

export const dynamic = 'force-dynamic';

export default async function CustomerPaymentsPage({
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

  const tPortal = await getTranslations('portal');
  const tPay = await getTranslations('payment');
  const tCust = await getTranslations('customer');
  const tVeh = await getTranslations('vehicle');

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

  const [payments, refunds] = await Promise.all([
    listCustomerPayments(session!.userId),
    listCustomerRefunds(session!.userId),
  ]);

  // Account sub-navigation (Stitch customer_portal_payment_methods); real routes only.
  const tabs = [
    { href: '/customer/locations', label: tCust('locationsTab'), active: false },
    { href: '/customer/payments', label: tPay('navPayments'), active: true },
    { href: '/customer/preferences', label: tCust('preferencesTab'), active: false },
    { href: '/customer/vehicles', label: tVeh('navMyVehicles'), active: false },
  ];

  return (
    <CustomerShell
      active="payments"
      fullName={session!.fullName}
      contactLabel={session!.mobileNumber ?? session!.email ?? ''}
      userId={session!.userId}
    >
      <main className="p-4 lg:p-8 max-w-6xl w-full mx-auto flex flex-col gap-6">
        <nav
          aria-label={tPay('accountNavAria')}
          className="flex flex-wrap items-center gap-2 border-b border-border pb-3"
        >
          {tabs.map((tab) => (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={tab.active ? 'page' : undefined}
              className={cn(
                'px-3 py-1.5 rounded-lg text-xs font-semibold border',
                tab.active
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-surface-white text-muted-foreground border-border hover:border-primary'
              )}
            >
              {tab.label}
            </Link>
          ))}
        </nav>

        <div>
          <h1 className="font-heading text-2xl font-bold text-primary text-balance">
            {tPay('title')}
          </h1>
          <p className="text-sm text-muted-foreground text-pretty">{tPay('subtitle')}</p>
        </div>

        <section className="bg-surface-white rounded-xl border border-border p-6 flex items-start gap-3">
          <ShieldCheck className="h-5 w-5 text-primary shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="font-heading text-lg font-bold text-primary">{tPay('methodsTitle')}</h2>
            <p className="text-sm text-muted-foreground">{tPay('methodsNotice')}</p>
          </div>
        </section>

        <CustomerPaymentsPanel initialPayments={payments} />

        <RefundList refunds={refunds} summary={summarizeRefunds(refunds)} />
      </main>
    </CustomerShell>
  );
}
