import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { ErrorState } from '@/components/common/error-state';
import { SiteHeader } from '@/components/layouts/site-header';
import { AdminShell } from '@/modules/administration/presentation/admin-shell';
import {
  listDriversWithStrikes,
  listNoShowReports,
} from '@/modules/booking/infrastructure/booking-policy-admin-repository';
import { getBookingPolicyDto } from '@/modules/booking/infrastructure/booking-policy-settings';
import { AdminPoliciesPanel } from '@/modules/booking/presentation/admin-policies-panel';
import { getCurrentSession } from '@/modules/identity';
import { hasPermission } from '@/shared/auth';

export const dynamic = 'force-dynamic';

export default async function AdminPoliciesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const session = await getCurrentSession();
  if (!session) {
    redirect({ href: '/admin/login', locale });
  }

  const [t, tPortal] = await Promise.all([
    getTranslations('bookingPolicy'),
    getTranslations('portal'),
  ]);

  if (!session!.roles.includes('ADMIN') || !hasPermission(session!.roles, 'policy:manage')) {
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

  const [policy, reports, strikes] = await Promise.all([
    getBookingPolicyDto(),
    listNoShowReports(),
    listDriversWithStrikes(),
  ]);

  return (
    <AdminShell active="policies" fullName={session!.fullName} userId={session!.userId}>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        <div>
          <h1 className="font-heading text-2xl font-bold text-primary">{t('adminTitle')}</h1>
          <p className="text-sm text-muted-foreground">{t('adminSubtitle')}</p>
        </div>
        <AdminPoliciesPanel
          initialPolicy={policy}
          initialReports={reports}
          initialStrikes={strikes}
        />
      </main>
    </AdminShell>
  );
}
