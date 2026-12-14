import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ErrorState } from '@/components/common/error-state';
import { SiteHeader } from '@/components/layouts/site-header';
import { redirect } from '@/i18n/navigation';
import { AdminShell } from '@/modules/administration/presentation/admin-shell';
import { AdminSystemStatusPanel } from '@/modules/administration/presentation/admin-system-status-panel';
import { getCurrentSession } from '@/modules/identity';
import { hasPermission } from '@/shared/auth';
import { buildSystemStatus } from '@/shared/ops/system-status';

export const dynamic = 'force-dynamic';

export default async function AdminSystemStatusPage({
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
    getTranslations('systemStatus'),
    getTranslations('portal'),
  ]);

  if (!session!.roles.includes('ADMIN') || !hasPermission(session!.roles, 'admin:access')) {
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

  const status = buildSystemStatus(process.env);

  return (
    <AdminShell active="dashboard" fullName={session!.fullName} userId={session!.userId}>
      <main className="mx-auto w-full max-w-5xl flex-1 space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <div>
          <h1 className="font-heading text-2xl font-bold text-primary">{t('title')}</h1>
          <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
        </div>
        <AdminSystemStatusPanel status={status} />
      </main>
    </AdminShell>
  );
}
