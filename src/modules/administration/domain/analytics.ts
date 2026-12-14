import { ValidationError } from '@/shared/errors';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_RANGE_DAYS = 366;

export const RANGE_PRESETS = ['7d', '30d', '90d', 'this_month', 'last_month', 'custom'] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];

export interface DateRange {
  preset: RangePreset;
  /** Inclusive IST calendar dates, YYYY-MM-DD. */
  from: string;
  to: string;
  /** UTC instant of 00:00 IST on `from`. */
  start: Date;
  /** UTC instant of 00:00 IST on the day after `to` (exclusive upper bound). */
  endExclusive: Date;
  days: number;
}

/** YYYY-MM-DD of the IST calendar day containing the instant. */
export function istDateKey(date: Date): string {
  return new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function isValidDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** UTC instant of 00:00 IST on the given IST calendar date. */
export function istDayStartUtc(key: string): Date {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d) - IST_OFFSET_MS);
}

export function addDaysToKey(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function daysBetweenInclusive(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = to.split('-').map(Number) as [number, number, number];
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / DAY_MS) + 1;
}

export function enumerateDayKeys(from: string, to: string): string[] {
  const n = daysBetweenInclusive(from, to);
  return Array.from({ length: Math.max(0, n) }, (_, i) => addDaysToKey(from, i));
}

function buildRange(preset: RangePreset, from: string, to: string): DateRange {
  return {
    preset,
    from,
    to,
    start: istDayStartUtc(from),
    endExclusive: istDayStartUtc(addDaysToKey(to, 1)),
    days: daysBetweenInclusive(from, to),
  };
}

export interface RangeInput {
  preset?: string | null;
  from?: string | null;
  to?: string | null;
}

/**
 * Resolves a range selection to IST day boundaries. Presets: last 7/30/90 days (including today),
 * this month, last month, or a custom inclusive from-to (max 366 days).
 */
export function parseDateRange(input: RangeInput, now: Date = new Date()): DateRange {
  const preset = (input.preset ?? '30d') as RangePreset;
  if (!RANGE_PRESETS.includes(preset)) {
    throw new ValidationError('Unknown date range preset');
  }
  const today = istDateKey(now);

  if (preset === 'custom') {
    const { from, to } = input;
    if (!from || !to || !isValidDateKey(from) || !isValidDateKey(to)) {
      throw new ValidationError('Custom range needs valid from and to dates (YYYY-MM-DD)');
    }
    if (from > to) {
      throw new ValidationError('Range start must not be after range end');
    }
    if (daysBetweenInclusive(from, to) > MAX_RANGE_DAYS) {
      throw new ValidationError(`Range cannot exceed ${MAX_RANGE_DAYS} days`);
    }
    return buildRange('custom', from, to);
  }
  if (preset === 'this_month') {
    return buildRange(preset, `${today.slice(0, 7)}-01`, today);
  }
  if (preset === 'last_month') {
    const firstThis = `${today.slice(0, 7)}-01`;
    const lastDayPrev = addDaysToKey(firstThis, -1);
    return buildRange(preset, `${lastDayPrev.slice(0, 7)}-01`, lastDayPrev);
  }
  const n = preset === '7d' ? 7 : preset === '30d' ? 30 : 90;
  return buildRange(preset, addDaysToKey(today, -(n - 1)), today);
}

/** The period of equal length that ends the day before `range` starts. */
export function previousRange(range: DateRange): DateRange {
  const to = addDaysToKey(range.from, -1);
  const from = addDaysToKey(to, -(range.days - 1));
  return buildRange('custom', from, to);
}

/** Demo data is shown by default only on the demo environment. */
export function defaultIncludeDemo(appEnvironment: string | undefined): boolean {
  return appEnvironment === 'demo';
}

/** completed / (completed + cancelled + rejected) as a 0..1 fraction; null when undefined. */
export function completionRate(
  completed: number,
  cancelled: number,
  rejected: number
): number | null {
  const denominator = completed + cancelled + rejected;
  return denominator <= 0 ? null : completed / denominator;
}

/** Percent change vs a previous value, 1 decimal. null when it cannot be computed (previous = 0). */
export function deltaPercent(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}

export function averageFarePaise(gmvPaise: number, completedPaidTrips: number): number {
  return completedPaidTrips <= 0 ? 0 : Math.round(gmvPaise / completedPaidTrips);
}

export interface DailyPoint {
  date: string;
  bookings: number;
  completed: number;
  gmvPaise: number;
  commissionPaise: number;
}

/** Zero-filled series with exactly one point per IST day in the range. */
export function fillDailySeries(
  dayKeys: readonly string[],
  rows: readonly (Partial<DailyPoint> & { date: string })[]
): DailyPoint[] {
  const byDate = new Map<string, DailyPoint>(
    dayKeys.map((date) => [
      date,
      { date, bookings: 0, completed: 0, gmvPaise: 0, commissionPaise: 0 },
    ])
  );
  for (const row of rows) {
    const point = byDate.get(row.date);
    if (!point) continue;
    point.bookings += row.bookings ?? 0;
    point.completed += row.completed ?? 0;
    point.gmvPaise += row.gmvPaise ?? 0;
    point.commissionPaise += row.commissionPaise ?? 0;
  }
  return dayKeys.map((k) => byDate.get(k)!);
}

export interface AnalyticsKpis {
  bookingsRequested: number;
  bookingsAccepted: number;
  bookingsCompleted: number;
  bookingsCancelled: number;
  bookingsRejected: number;
  /** 0..1, null when there is nothing to divide. */
  completionRate: number | null;
  gmvPaise: number;
  refundsPaise: number;
  refundsCount: number;
  commissionPaise: number;
  driverNetPayablePaise: number;
  cashPaise: number;
  cashTrips: number;
  onlinePaise: number;
  onlineTrips: number;
  averageFarePaise: number;
  newCustomers: number;
  newDrivers: number;
  activeDrivers: number;
  prepayPaid: number;
  prepayRefunded: number;
  prepayExpired: number;
}

export const DELTA_KEYS = [
  'bookingsRequested',
  'bookingsAccepted',
  'bookingsCompleted',
  'bookingsCancelled',
  'bookingsRejected',
  'gmvPaise',
  'refundsPaise',
  'commissionPaise',
  'driverNetPayablePaise',
  'averageFarePaise',
  'newCustomers',
  'newDrivers',
  'activeDrivers',
] as const satisfies readonly (keyof AnalyticsKpis)[];

export type AnalyticsDeltas = Record<(typeof DELTA_KEYS)[number], number | null>;

export function computeDeltas(current: AnalyticsKpis, previous: AnalyticsKpis): AnalyticsDeltas {
  const out = {} as AnalyticsDeltas;
  for (const key of DELTA_KEYS) {
    out[key] = deltaPercent(current[key], previous[key]);
  }
  return out;
}

/** True when nothing at all happened in the range (drives the empty state). */
export function isEmptyKpis(k: AnalyticsKpis): boolean {
  return (
    k.bookingsRequested === 0 &&
    k.bookingsCompleted === 0 &&
    k.gmvPaise === 0 &&
    k.refundsCount === 0 &&
    k.newCustomers === 0 &&
    k.newDrivers === 0
  );
}
