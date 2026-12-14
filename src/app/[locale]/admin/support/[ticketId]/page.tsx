import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ErrorState } from '@/components/common/error-state';
import { SiteHeader } from '@/components/layouts/site-header';
import { redirect } from '@/i18n/navigation';
import { AdminShell } from '@/modules/administration/presentation/admin-shell';
import { getCurrentSession } from '@/modules/identity';
import { hasPermission } from '@/shared/auth';
import { NotFoundError } from '@/shared/errors';
import { getAdminSupportTicket } from '@/modules/support/application/support-service';
import { AdminTicketDetailView } from '@/modules/support/presentation/admin-ticket-detail-view';

export const dynamic = 'force-dynamic';

export default async function AdminSupportTicketPage({
  params,
}: {
  params: Promise<{ locale: string; ticketId: string }>;
}) {
  const { locale, ticketId } = await params;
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
  let ticket;
  try {
    ticket = await getAdminSupportTicket(session!.authSession, ticketId);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
  return (
    <AdminShell active="support" fullName={session!.fullName} userId={session!.userId}>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        <AdminTicketDetailView ticket={ticket} adminUserId={session!.userId} />
      </main>
    </AdminShell>
  );
}
