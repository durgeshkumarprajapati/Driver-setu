import { ArrowLeft } from 'lucide-react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentSession, getPortalHomePath } from '@/modules/identity';
import { getPaymentClientConfig, getPaymentDetailForActor } from '@/modules/payment';
import { PaymentCheckoutPanel } from '@/modules/payment/presentation/payment-checkout-panel';
import { CustomerShell } from '@/modules/customer/presentation/components/customer-shell';
import { SiteHeader } from '@/components/layouts/site-header';
import { ErrorState } from '@/components/common/error-state';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatInrFromPaise } from '@/shared/utils/format';

export const dynamic = 'force-dynamic';

export default async function CustomerPaymentDetailPage({
  params,
}: {
  params: Promise<{ locale: string; paymentId: string }>;
}) {
  const { locale, paymentId } = await params;
  setRequestLocale(locale);

  const session = await getCurrentSession();
  if (!session) {
    redirect({ href: '/login', locale });
  }

  const t = await getTranslations('payment');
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

  let payment;
  try {
    payment = await getPaymentDetailForActor(paymentId, session!.userId, false);
  } catch {
    notFound();
  }

  return (
    <CustomerShell
      active="payments"
      fullName={session!.fullName}
      contactLabel={session!.mobileNumber ?? session!.email ?? ''}
      userId={session!.userId}
    >
      <main className="mx-auto w-full max-w-4xl px-4 py-6 lg:px-8 space-y-6">
        <Link
          href="/customer/payments"
          className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
        >
          <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
          <span>{t('backToPayments')}</span>
        </Link>

        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
            <div>
              <CardTitle className="font-mono tabular-nums">{payment.paymentRef}</CardTitle>
              <CardDescription className="font-mono text-xs tabular-nums mt-1">
                {t('bookingRefLabel')}: {payment.bookingRef}
              </CardDescription>
            </div>
            <Badge variant={payment.status === 'CAPTURED' ? 'success' : 'gold'}>
              {payment.status}
            </Badge>
          </CardHeader>

          <CardContent className="space-y-4 text-sm">
            <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              {t('demoPricingNotice')}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <p className="text-xs text-muted-foreground">{t('amountLabel')}</p>
                <p className="font-heading text-2xl font-bold text-primary tabular-nums">
                  {formatInrFromPaise(payment.amountPaise)}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t('providerLabel')}</p>
                <p className="font-mono text-sm uppercase">{payment.provider}</p>
                {payment.providerOrderId ? (
                  <p className="font-mono text-xs text-muted-foreground tabular-nums">
                    {t('orderIdLabel')}: {payment.providerOrderId}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="border-t border-border pt-4 space-y-2">
              <p className="font-heading text-sm font-semibold text-primary">{t('refundsTitle')}</p>
              {payment.refunds.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t('noRefunds')}</p>
              ) : (
                <ul className="space-y-2 text-xs">
                  {payment.refunds.map((r) => (
                    <li
                      key={r.id}
                      className="flex items-center justify-between rounded-lg border border-border p-2.5"
                    >
                      <span className="font-mono tabular-nums">
                        {formatInrFromPaise(r.amountPaise)}
                      </span>
                      <Badge variant={r.status === 'PROCESSED' ? 'success' : 'outline'}>
                        {r.status}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </CardContent>
        </Card>

        <PaymentCheckoutPanel
          paymentId={payment.id}
          status={payment.status}
          provider={payment.provider}
          amountPaise={payment.amountPaise}
          paymentRef={payment.paymentRef}
          providerPaymentId={payment.providerPaymentId}
          {...getPaymentClientConfig()}
        />
      </main>
    </CustomerShell>
  );
}
