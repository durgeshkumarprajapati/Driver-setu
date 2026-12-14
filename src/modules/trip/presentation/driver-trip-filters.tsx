import { Download } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DRIVER_TRIP_EXPORT_ROW_LIMIT,
  DRIVER_TRIP_PAYMENT_FILTERS,
  DRIVER_TRIP_STATUS_FILTERS,
  type DriverTripPaymentFilter,
  type DriverTripReportFilters,
  type DriverTripStatusFilter,
} from '@/modules/trip/domain/driver-trip-report';

const FIELD_CLASS =
  'flex h-10 w-full rounded-lg border border-input bg-surface-white px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

function filterParams(filters: DriverTripReportFilters): URLSearchParams {
  const sp = new URLSearchParams();
  if (filters.from) sp.set('from', filters.from);
  if (filters.to) sp.set('to', filters.to);
  if (filters.status !== 'ALL') sp.set('status', filters.status);
  if (filters.payment !== 'ALL') sp.set('payment', filters.payment);
  if (filters.q) sp.set('q', filters.q);
  return sp;
}

export function driverTripsHref(filters: DriverTripReportFilters, page: number): string {
  const sp = filterParams(filters);
  if (page > 1) sp.set('page', String(page));
  const qs = sp.toString();
  return qs ? `/driver/trips?${qs}` : '/driver/trips';
}

export function driverTripsExportHref(filters: DriverTripReportFilters): string {
  const qs = filterParams(filters).toString();
  return qs ? `/api/driver/trips/export?${qs}` : '/api/driver/trips/export';
}

/** Plain GET form (filters live in the URL) plus a CSV download link that carries the same filters. */
export function DriverTripFilterBar({
  filters,
  errorMessage,
}: {
  filters: DriverTripReportFilters;
  errorMessage?: string | null;
}) {
  const t = useTranslations('tripReports');

  function statusLabel(s: DriverTripStatusFilter): string {
    switch (s) {
      case 'COMPLETED':
        return t('statusCompleted');
      case 'CANCELLED':
        return t('statusCancelled');
      case 'IN_PROGRESS':
        return t('statusInProgress');
      default:
        return t('statusAll');
    }
  }
  function paymentLabel(p: DriverTripPaymentFilter): string {
    switch (p) {
      case 'ONLINE':
        return t('paymentOnline');
      case 'CASH':
        return t('paymentCash');
      default:
        return t('paymentAll');
    }
  }

  return (
    <div className="space-y-3">
      <form
        method="get"
        role="search"
        aria-label={t('filtersAria')}
        className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-surface-white p-4 sm:grid-cols-2"
        data-testid="driver-trip-filters"
      >
        <div className="space-y-1">
          <label htmlFor="dt-from" className="text-xs font-semibold text-muted-foreground">
            {t('fromLabel')}
          </label>
          <Input id="dt-from" name="from" type="date" defaultValue={filters.from ?? ''} />
        </div>
        <div className="space-y-1">
          <label htmlFor="dt-to" className="text-xs font-semibold text-muted-foreground">
            {t('toLabel')}
          </label>
          <Input id="dt-to" name="to" type="date" defaultValue={filters.to ?? ''} />
        </div>
        <div className="space-y-1">
          <label htmlFor="dt-status" className="text-xs font-semibold text-muted-foreground">
            {t('statusLabel')}
          </label>
          <select
            id="dt-status"
            name="status"
            defaultValue={filters.status}
            className={FIELD_CLASS}
            data-testid="dt-status"
          >
            {DRIVER_TRIP_STATUS_FILTERS.map((s) => (
              <option key={s} value={s}>
                {statusLabel(s)}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="dt-payment" className="text-xs font-semibold text-muted-foreground">
            {t('paymentLabel')}
          </label>
          <select
            id="dt-payment"
            name="payment"
            defaultValue={filters.payment}
            className={FIELD_CLASS}
            data-testid="dt-payment"
          >
            {DRIVER_TRIP_PAYMENT_FILTERS.map((p) => (
              <option key={p} value={p}>
                {paymentLabel(p)}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1 sm:col-span-2">
          <label htmlFor="dt-q" className="text-xs font-semibold text-muted-foreground">
            {t('searchLabel')}
          </label>
          <Input
            id="dt-q"
            name="q"
            type="search"
            maxLength={40}
            defaultValue={filters.q ?? ''}
            placeholder={t('searchPlaceholder')}
            data-testid="dt-q"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <Button type="submit" data-testid="dt-apply">
            {t('applyFilters')}
          </Button>
          <Button asChild variant="outline">
            <Link href="/driver/trips">{t('clearFilters')}</Link>
          </Button>
        </div>
        {errorMessage ? (
          <p className="text-sm font-medium text-destructive sm:col-span-2" role="alert">
            {errorMessage}
          </p>
        ) : null}
      </form>

      <div className="flex flex-wrap items-center gap-3">
        <Button asChild variant="accent" size="sm">
          <a href={driverTripsExportHref(filters)} download data-testid="dt-download-csv">
            <Download aria-hidden="true" />
            {t('downloadCsv')}
          </a>
        </Button>
        <p className="text-xs text-muted-foreground">
          {t('exportLimitNote', { limit: DRIVER_TRIP_EXPORT_ROW_LIMIT })}
        </p>
      </div>
    </div>
  );
}
