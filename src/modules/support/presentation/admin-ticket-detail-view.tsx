import { ArrowLeft } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import type { AdminTicketDetailDto } from '@/modules/support/infrastructure/support-repository';
import { AdminTicketControls } from '@/modules/support/presentation/admin-ticket-controls';
import {
  TicketPriorityBadge,
  TicketStatusBadge,
} from '@/modules/support/presentation/ticket-status-badge';
import { TicketThread } from '@/modules/support/presentation/ticket-thread';

export async function AdminTicketDetailView({
  ticket,
  adminUserId,
}: {
  ticket: AdminTicketDetailDto;
  adminUserId: string;
}) {
  const t = await getTranslations('supportDesk');
  const format = await getFormatter();
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <Link
        href="/admin/support"
        className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
      >
        <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
        {t('backToQueue')}
      </Link>

      <header className="flex flex-col gap-2 rounded-xl border border-border bg-surface-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs text-muted-foreground">{ticket.ticketRef}</span>
          <TicketStatusBadge status={ticket.status} />
          <TicketPriorityBadge priority={ticket.priority} />
        </div>
        <h1 className="font-heading text-xl font-bold text-primary break-words [overflow-wrap:anywhere]">
          {ticket.subject}
        </h1>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">{t('requester')}</dt>
            <dd className="break-words">
              {ticket.requesterName} ({t(`role_${ticket.requesterRole}`)})
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('mobile')}</dt>
            <dd className="tabular-nums">{ticket.requesterMobile ?? t('notAvailable')}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('categoryLabel')}</dt>
            <dd>{t(`category_${ticket.category}`)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('booking')}</dt>
            <dd className="font-mono">{ticket.bookingRef ?? t('notAvailable')}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('assignedTo')}</dt>
            <dd>
              {ticket.assignedAdminId === adminUserId
                ? t('assignedToYou')
                : (ticket.assignedAdminName ?? t('unassigned'))}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('createdAt')}</dt>
            <dd>
              {format.dateTime(new Date(ticket.createdAt), {
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZone: 'Asia/Kolkata',
              })}
            </dd>
          </div>
        </dl>
      </header>

      <TicketThread messages={ticket.messages} viewer="admin" />
      <AdminTicketControls
        ticketId={ticket.id}
        status={ticket.status}
        priority={ticket.priority}
        assignedToMe={ticket.assignedAdminId === adminUserId}
      />
    </div>
  );
}
