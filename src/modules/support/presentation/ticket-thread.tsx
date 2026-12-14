import { useFormatter, useTranslations } from 'next-intl';
import { cn } from '@/shared/utils/cn';
import type { TicketMessageDto } from '@/modules/support/infrastructure/support-repository';

/**
 * Chat-like thread. Message bodies are rendered as plain text (React escapes them; whitespace is
 * preserved with CSS), so user/admin supplied markup can never execute.
 * `viewer="requester"` labels messages You / DriverSetu Support; `viewer="admin"` shows real names.
 */
export function TicketThread({
  messages,
  viewer,
}: {
  messages: TicketMessageDto[];
  viewer: 'requester' | 'admin';
}) {
  const t = useTranslations('supportDesk');
  const format = useFormatter();
  return (
    <ol className="flex flex-col gap-3" aria-label={t('threadLabel')}>
      {messages.map((m) => {
        // Requester side: own messages on the end; admin side: staff messages on the end.
        const mine = viewer === 'requester' ? m.authorKind === 'you' : m.authorKind === 'support';
        const label = m.isInternalNote
          ? t('internalNote')
          : viewer === 'admin'
            ? (m.authorName ?? t('authorSupport'))
            : m.authorKind === 'you'
              ? t('authorYou')
              : t('authorSupport');
        return (
          <li
            key={m.id}
            data-testid={m.isInternalNote ? 'ticket-note' : 'ticket-message'}
            className={cn(
              'flex flex-col gap-1 max-w-[85%]',
              mine ? 'ms-auto items-end' : 'me-auto items-start'
            )}
          >
            <div
              className={cn(
                'rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap break-words [overflow-wrap:anywhere]',
                m.isInternalNote
                  ? 'border border-dashed border-accent bg-accent-container text-primary'
                  : mine
                    ? 'bg-primary text-primary-foreground'
                    : 'border border-border bg-surface-white text-foreground'
              )}
            >
              {m.body}
            </div>
            <p className="text-xs text-muted-foreground">
              {label} ·{' '}
              <time dateTime={m.createdAt}>
                {format.dateTime(new Date(m.createdAt), {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                  timeZone: 'Asia/Kolkata',
                })}
              </time>
            </p>
          </li>
        );
      })}
    </ol>
  );
}
