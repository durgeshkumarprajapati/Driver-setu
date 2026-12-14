import { Suspense } from 'react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirectAuthenticatedToDashboard } from '@/modules/identity';
import { AuthShell } from '@/modules/identity/presentation/auth-shell';
import { CustomerAuthForm } from '@/modules/identity/presentation/customer-auth-form';

export const dynamic = 'force-dynamic';

export default async function CustomerLoginPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  await redirectAuthenticatedToDashboard(locale);
  const tNav = await getTranslations('nav');

  return (
    <AuthShell portalBadge={tNav('customerPortal')}>
      <Suspense fallback={null}>
        <CustomerAuthForm />
      </Suspense>
    </AuthShell>
  );
}
