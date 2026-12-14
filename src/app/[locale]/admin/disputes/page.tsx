import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentSession } from '@/modules/identity';
import { AdminShell } from '@/modules/administration/presentation/admin-shell';
import { listAdminDisputes, listAdminReviews } from '@/modules/disputes';
import { AdminDisputesReviewsPanel } from '@/modules/disputes/presentation/admin-disputes-reviews-panel';
import { SiteHeader } from '@/components/layouts/site-header';
import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/common/error-state';

export const dynamic = 'force-dynamic';

export default async function AdminDisputesPage({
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

  const t = await getTranslations('disputes');
  const tAdmin = await getTranslations('admin');
  const tPortal = await getTranslations('portal');

  if (!session!.roles.includes('ADMIN')) {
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

  const [disputes, reviews] = await Promise.all([listAdminDisputes(), listAdminReviews()]);

  return (
    <AdminShell active="disputes" fullName={session!.fullName} userId={session!.userId}>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-heading text-2xl font-bold text-primary">{t('adminPageTitle')}</h1>
            <p className="text-sm text-muted-foreground">{t('adminPageSubtitle')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/admin">{tAdmin('backToConsole')}</Link>
            </Button>
          </div>
        </div>

        <AdminDisputesReviewsPanel initialDisputes={disputes} initialReviews={reviews} />
      </main>
    </AdminShell>
  );
}
