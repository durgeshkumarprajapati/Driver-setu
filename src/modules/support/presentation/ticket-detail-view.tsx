import { ArrowLeft } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import type { TicketDetailDto } from '@/modules/support/infrastructure/support-repository';
import { TicketReplyPanel } from '@/modules/support/presentation/ticket-reply-panel';
import {
  TicketPriorityBadge,
  TicketStatusBadge,
} from '@/modules/support/presentation/ticket-status-badge';
import { TicketThread } from '@/modules/support/presentation/ticket-thread';

export async function SupportTicketDetailView({
  ticket,
  basePath,
}: {
  ticket: TicketDetailDto;
  basePath: string;
}) {
  const t = await getTranslations('supportDesk');
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <Link
        href={basePath}
        className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
      >
        <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
        {t('backToTickets')}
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
        <p className="text-xs text-muted-foreground">
          {t(`category_${ticket.category}`)}
          {ticket.bookingRef ? ` · ${t('linkedBooking', { ref: ticket.bookingRef })}` : ''}
        </p>
      </header>

      <TicketThread messages={ticket.messages} viewer="requester" />
      <TicketReplyPanel ticketId={ticket.id} closed={ticket.status === 'CLOSED'} />
    </div>
  );
}
