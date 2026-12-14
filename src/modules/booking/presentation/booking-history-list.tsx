import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  BOOKING_STATUS_GROUPS,
  type BookingHistoryFilters,
  type BookingHistoryPage,
  type BookingStatusGroup,
} from '@/modules/booking/domain/booking-history';

const FIELD_CLASS =
  'flex h-10 w-full rounded-lg border border-input bg-surface-white px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function bookingHistoryHref(
  filters: Pick<BookingHistoryFilters, 'status' | 'from' | 'to' | 'q'>,
  page: number
): string {
  const sp = new URLSearchParams();
  if (filters.status !== 'ALL') sp.set('status', filters.status);
  if (filters.from) sp.set('from', filters.from);
  if (filters.to) sp.set('to', filters.to);
  if (filters.q) sp.set('q', filters.q);
  if (page > 1) sp.set('page', String(page));
  const qs = sp.toString();
  return qs ? `/customer/bookings?${qs}` : '/customer/bookings';
}

/** Plain GET form: filters live in the URL, so results are linkable and work without JavaScript. */
export function BookingHistoryFilterBar({
  filters,
  errorMessage,
}: {
  filters: Pick<BookingHistoryFilters, 'status' | 'from' | 'to' | 'q'>;
  errorMessage?: string | null;
}) {
  const t = useTranslations('bookingHistory');

  function groupLabel(group: BookingStatusGroup): string {
    switch (group) {
      case 'UPCOMING':
        return t('groupUpcoming');
      case 'IN_PROGRESS':
        return t('groupInProgress');
      case 'COMPLETED':
        return t('groupCompleted');
      case 'CANCELLED':
        return t('groupCancelled');
      case 'DECLINED':
        return t('groupDeclined');
      default:
        return t('groupAll');
    }
  }

  return (
    <form
      method="get"
      role="search"
      aria-label={t('filtersAria')}
      className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-surface-white p-4 sm:grid-cols-2 lg:grid-cols-5"
      data-testid="booking-history-filters"
    >
      <div className="space-y-1">
        <label htmlFor="bh-status" className="text-xs font-semibold text-muted-foreground">
          {t('statusLabel')}
        </label>
        <select
          id="bh-status"
          name="status"
          defaultValue={filters.status}
          className={FIELD_CLASS}
          data-testid="bh-status"
        >
          {BOOKING_STATUS_GROUPS.map((g) => (
            <option key={g} value={g}>
              {groupLabel(g)}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1">
        <label htmlFor="bh-from" className="text-xs font-semibold text-muted-foreground">
          {t('fromLabel')}
        </label>
        <Input id="bh-from" name="from" type="date" defaultValue={filters.from ?? ''} />
      </div>
      <div className="space-y-1">
        <label htmlFor="bh-to" className="text-xs font-semibold text-muted-foreground">
          {t('toLabel')}
        </label>
        <Input id="bh-to" name="to" type="date" defaultValue={filters.to ?? ''} />
      </div>
      <div className="space-y-1">
        <label htmlFor="bh-q" className="text-xs font-semibold text-muted-foreground">
          {t('searchLabel')}
        </label>
        <Input
          id="bh-q"
          name="q"
          type="search"
          maxLength={60}
          defaultValue={filters.q ?? ''}
          placeholder={t('searchPlaceholder')}
          data-testid="bh-q"
        />
      </div>
      <div className="flex items-end gap-2">
        <Button type="submit" data-testid="bh-apply">
          {t('applyFilters')}
        </Button>
        <Button asChild variant="outline">
          <Link href="/customer/bookings">{t('clearFilters')}</Link>
        </Button>
      </div>
      {errorMessage ? (
        <p
          className="text-sm font-medium text-destructive sm:col-span-2 lg:col-span-5"
          role="alert"
        >
          {errorMessage}
        </p>
      ) : null}
    </form>
  );
}

export function BookingHistoryPagination({
  result,
  filters,
}: {
  result: Pick<BookingHistoryPage, 'page' | 'totalPages' | 'total' | 'pageSize'>;
  filters: Pick<BookingHistoryFilters, 'status' | 'from' | 'to' | 'q'>;
}) {
  const t = useTranslations('bookingHistory');
  const { page, totalPages, total, pageSize } = result;
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(total, page * pageSize);

  return (
    <nav
      aria-label={t('paginationAria')}
      className="flex flex-wrap items-center justify-between gap-3"
      data-testid="booking-history-pagination"
    >
      <p className="text-xs text-muted-foreground tabular-nums" data-testid="booking-history-total">
        {t('showing', { first, last, total })}
      </p>
      {totalPages > 1 ? (
        <div className="flex items-center gap-2">
          {page > 1 ? (
            <Button asChild variant="outline" size="sm">
              <Link href={bookingHistoryHref(filters, page - 1)} rel="prev">
                {t('previous')}
              </Link>
            </Button>
          ) : null}
          <span className="text-xs tabular-nums text-muted-foreground">
            {t('pageOf', { page, totalPages })}
          </span>
          {page < totalPages ? (
            <Button asChild variant="outline" size="sm">
              <Link href={bookingHistoryHref(filters, page + 1)} rel="next">
                {t('next')}
              </Link>
            </Button>
          ) : null}
        </div>
      ) : null}
    </nav>
  );
}
