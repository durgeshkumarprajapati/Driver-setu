import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { EmptyState } from '@/components/common/empty-state';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import {
  SUPPORT_TICKET_CATEGORIES,
  SUPPORT_TICKET_PRIORITIES,
  SUPPORT_TICKET_STATUSES,
  type SupportTicketStatusValue,
} from '@/modules/support/domain/support-rules';
import type {
  AdminTicketSummaryDto,
  Paged,
} from '@/modules/support/infrastructure/support-repository';
import {
  TicketPriorityBadge,
  TicketStatusBadge,
} from '@/modules/support/presentation/ticket-status-badge';
import type { AdminListQuery } from '@/modules/support/validation/support-schema';

const SELECT_CLASS =
  'h-10 w-full rounded-lg border border-input bg-surface-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export async function AdminTicketQueue({
  data,
  counts,
  query,
}: {
  data: Paged<AdminTicketSummaryDto>;
  counts: Record<SupportTicketStatusValue, number>;
  query: AdminListQuery;
}) {
  const t = await getTranslations('supportDesk');
  const format = await getFormatter();
  const locale = await getLocale();
  const pageHref = (page: number) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (k === 'page' || k === 'pageSize' || v === undefined || v === '') continue;
      qs.set(k, String(v));
    }
    if (page > 1) qs.set('page', String(page));
    const s = qs.toString();
    return `/admin/support${s ? `?${s}` : ''}`;
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="font-heading text-2xl font-bold text-primary">{t('adminTitle')}</h1>
        <p className="text-sm text-muted-foreground">{t('adminSubtitle')}</p>
      </div>

      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-5" aria-label={t('countsLabel')}>
        {SUPPORT_TICKET_STATUSES.map((s) => (
          <li key={s} className="rounded-xl border border-border bg-surface-white p-3">
            <p className="text-xs text-muted-foreground">{t(`status_${s}`)}</p>
            <p className="font-heading text-xl font-bold text-primary" data-testid={`count-${s}`}>
              {counts[s]}
            </p>
          </li>
        ))}
      </ul>

      <form
        method="get"
        action={`/${locale}/admin/support`}
        className="grid gap-3 rounded-xl border border-border bg-surface-white p-4 sm:grid-cols-2 lg:grid-cols-5"
      >
        <div className="flex flex-col gap-1 sm:col-span-2 lg:col-span-5">
          <label htmlFor="sq" className="text-sm font-medium">
            {t('searchLabel')}
          </label>
          <input
            id="sq"
            name="q"
            defaultValue={query.q ?? ''}
            maxLength={60}
            placeholder={t('searchPlaceholder')}
            className={SELECT_CLASS}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="sstatus" className="text-sm font-medium">
            {t('statusLabel')}
          </label>
          <select
            id="sstatus"
            name="status"
            defaultValue={query.status ?? ''}
            className={SELECT_CLASS}
          >
            <option value="">{t('filterAll')}</option>
            <option value="ACTIVE">{t('filterActive')}</option>
            {SUPPORT_TICKET_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`status_${s}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="scat" className="text-sm font-medium">
            {t('categoryLabel')}
          </label>
          <select
            id="scat"
            name="category"
            defaultValue={query.category ?? ''}
            className={SELECT_CLASS}
          >
            <option value="">{t('filterAll')}</option>
            {SUPPORT_TICKET_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`category_${c}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="srole" className="text-sm font-medium">
            {t('requesterRoleLabel')}
          </label>
          <select
            id="srole"
            name="requesterRole"
            defaultValue={query.requesterRole ?? ''}
            className={SELECT_CLASS}
          >
            <option value="">{t('filterAll')}</option>
            <option value="CUSTOMER">{t('role_CUSTOMER')}</option>
            <option value="DRIVER">{t('role_DRIVER')}</option>
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="sprio" className="text-sm font-medium">
            {t('priorityLabel')}
          </label>
          <select
            id="sprio"
            name="priority"
            defaultValue={query.priority ?? ''}
            className={SELECT_CLASS}
          >
            <option value="">{t('filterAll')}</option>
            {SUPPORT_TICKET_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {t(`priority_${p}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-end">
          <Button type="submit" className="w-full">
            {t('applyFilters')}
          </Button>
        </div>
      </form>

      {data.items.length === 0 ? (
        <EmptyState title={t('adminEmptyTitle')} description={t('adminEmptyDescription')} />
      ) : (
        <ul className="flex flex-col gap-2" data-testid="admin-ticket-list">
          {data.items.map((tk) => (
            <li key={tk.id}>
              <Link
                href={`/admin/support/${tk.id}`}
                className="flex flex-col gap-1.5 rounded-xl border border-border bg-surface-white p-4 hover:border-primary/40"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-muted-foreground">{tk.ticketRef}</span>
                  <TicketStatusBadge status={tk.status} />
                  <TicketPriorityBadge priority={tk.priority} />
                </div>
                <p className="font-semibold text-primary break-words [overflow-wrap:anywhere]">
                  {tk.subject}
                </p>
                <p className="text-xs text-muted-foreground break-words">
                  {tk.requesterName} ({t(`role_${tk.requesterRole}`)}
                  {tk.requesterMobile ? `, ${tk.requesterMobile}` : ''}) ·{' '}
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
              <Link href={pageHref(data.page - 1)}>{t('previous')}</Link>
            </Button>
          ) : (
            <span />
          )}
          <span className="text-sm text-muted-foreground">
            {t('pageOf', { page: data.page, total: data.totalPages })}
          </span>
          {data.page < data.totalPages ? (
            <Button asChild variant="outline" size="sm">
              <Link href={pageHref(data.page + 1)}>{t('next')}</Link>
            </Button>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </div>
  );
}
