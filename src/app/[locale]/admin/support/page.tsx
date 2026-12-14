import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ErrorState } from '@/components/common/error-state';
import { SiteHeader } from '@/components/layouts/site-header';
import { redirect } from '@/i18n/navigation';
import { AdminShell } from '@/modules/administration/presentation/admin-shell';
import { getCurrentSession } from '@/modules/identity';
import { hasPermission } from '@/shared/auth';
import { listAdminSupportTickets } from '@/modules/support/application/support-service';
import { AdminTicketQueue } from '@/modules/support/presentation/admin-ticket-queue';
import { adminListQuerySchema } from '@/modules/support/validation/support-schema';

export const dynamic = 'force-dynamic';

export default async function AdminSupportPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const session = await getCurrentSession();
  if (!session) {
    redirect({ href: '/admin/login', locale });
  }
  if (!hasPermission(session!.roles, 'support:manage')) {
    const tPortal = await getTranslations('portal');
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

  const raw = Object.fromEntries(
    Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])
  );
  const cleaned = Object.fromEntries(
    Object.entries(raw).filter(([, v]) => v !== '' && v !== undefined)
  );
  const parsed = adminListQuerySchema.safeParse(cleaned);
  const query = parsed.success ? parsed.data : adminListQuerySchema.parse({});
  const data = await listAdminSupportTickets(session!.authSession, query);

  return (
    <AdminShell active="support" fullName={session!.fullName} userId={session!.userId}>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        <AdminTicketQueue data={data} counts={data.counts} query={query} />
      </main>
    </AdminShell>
  );
}
