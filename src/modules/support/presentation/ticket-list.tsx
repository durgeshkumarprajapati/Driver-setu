import { Plus } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';
import { EmptyState } from '@/components/common/empty-state';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import { STATUS_GROUPS, type StatusGroup } from '@/modules/support/domain/support-rules';
import type { Paged, TicketSummaryDto } from '@/modules/support/infrastructure/support-repository';
import { TicketStatusBadge } from '@/modules/support/presentation/ticket-status-badge';
import { cn } from '@/shared/utils/cn';

/** Requester ticket list. `basePath` is '/customer/support' or '/driver/support'. */
export async function SupportTicketList({
  data,
  group,
  basePath,
}: {
  data: Paged<TicketSummaryDto>;
  group: StatusGroup;
  basePath: string;
}) {
  const t = await getTranslations('supportDesk');
  const format = await getFormatter();
  const href = (g: StatusGroup, page: number) => {
    const qs = new URLSearchParams();
    if (g !== 'all') qs.set('group', g);
    if (page > 1) qs.set('page', String(page));
    const s = qs.toString();
    return `${basePath}${s ? `?${s}` : ''}`;
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-heading text-2xl font-bold text-primary">{t('listTitle')}</h1>
          <p className="text-sm text-muted-foreground">{t('listSubtitle')}</p>
        </div>
        <Button asChild>
          <Link href={`${basePath}/new`}>
            <Plus aria-hidden="true" />
            {t('newTicket')}
          </Link>
        </Button>
      </div>

      <nav aria-label={t('filterLabel')} className="flex flex-wrap gap-2">
        {STATUS_GROUPS.map((g) => (
          <Link
            key={g}
            href={href(g, 1)}
            aria-current={g === group ? 'page' : undefined}
            className={cn(
              'rounded-full border px-3 py-1 text-sm font-medium',
              g === group
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-surface-white text-foreground hover:bg-muted'
            )}
          >
            {t(`group_${g}`)}
          </Link>
        ))}
      </nav>

      {data.items.length === 0 ? (
        <EmptyState
          title={t('emptyTitle')}
          description={t('emptyDescription')}
          action={
            <Button asChild variant="outline">
              <Link href={`${basePath}/new`}>{t('newTicket')}</Link>
            </Button>
          }
        />
      ) : (
        <ul className="flex flex-col gap-2" data-testid="ticket-list">
          {data.items.map((tk) => (
            <li key={tk.id}>
              <Link
                href={`${basePath}/${tk.id}`}
                className="flex flex-col gap-1 rounded-xl border border-border bg-surface-white p-4 hover:border-primary/40"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs text-muted-foreground">{tk.ticketRef}</span>
                  <TicketStatusBadge status={tk.status} />
                </div>
                <p className="font-semibold text-primary break-words [overflow-wrap:anywhere]">
                  {tk.subject}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t(`category_${tk.category}`)} ·{' '}
                  {t('updatedAt', {
                    date: format.dateTime(new Date(tk.lastMessageAt), {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                      timeZone: 'Asia/Kolkata',
                    }),
                  })}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {data.totalPages > 1 ? (
        <nav aria-label={t('paginationLabel')} className="flex items-center justify-between gap-2">
          {data.page > 1 ? (
            <Button asChild variant="outline" size="sm">
              <Link href={href(group, data.page - 1)}>{t('previous')}</Link>
            </Button>
          ) : (
            <span />
          )}
          <span className="text-sm text-muted-foreground">
            {t('pageOf', { page: data.page, total: data.totalPages })}
          </span>
          {data.page < data.totalPages ? (
            <Button asChild variant="outline" size="sm">
              <Link href={href(group, data.page + 1)}>{t('next')}</Link>
            </Button>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </div>
  );
}
