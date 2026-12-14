import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { getCurrentSession, getPortalHomePath } from '@/modules/identity';
import { CustomerShell } from '@/modules/customer/presentation/components/customer-shell';
import { HelpCenter, getSupportEmail } from '@/modules/support/presentation/help-center';
import { SiteHeader } from '@/components/layouts/site-header';
import { ErrorState } from '@/components/common/error-state';

export const dynamic = 'force-dynamic';

export default async function CustomerHelpPage({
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

  if (!session!.roles.includes('CUSTOMER')) {
    const tPortal = await getTranslations('portal');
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

  return (
    <CustomerShell
      active="help"
      fullName={session!.fullName}
      contactLabel={session!.mobileNumber ?? session!.email ?? ''}
      userId={session!.userId}
    >
      <main className="w-full px-4 py-6 lg:px-8">
        <HelpCenter audience="customer" supportEmail={getSupportEmail()} />
      </main>
    </CustomerShell>
  );
}
