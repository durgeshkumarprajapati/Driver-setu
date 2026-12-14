const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export interface IstPeriodStarts {
  /** 00:00 IST today, as a UTC instant. */
  dayStart: Date;
  /** 00:00 IST on the most recent Monday. */
  weekStart: Date;
  /** 00:00 IST on the 1st of the current month. */
  monthStart: Date;
}

/**
 * Calendar boundaries for earnings tiles. DriverSetu operates in India, so "today / this week /
 * this month" follow Indian Standard Time (UTC+05:30, no DST), independent of the server timezone.
 */
export function istPeriodStarts(now: Date): IstPeriodStarts {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = ist.getUTCMonth();
  const d = ist.getUTCDate();
  const daysSinceMonday = (ist.getUTCDay() + 6) % 7;
  const istMidnightToUtc = (yy: number, mm: number, dd: number) =>
    new Date(Date.UTC(yy, mm, dd) - IST_OFFSET_MS);
  return {
    dayStart: istMidnightToUtc(y, m, d),
    weekStart: istMidnightToUtc(y, m, d - daysSinceMonday),
    monthStart: istMidnightToUtc(y, m, 1),
  };
}

/** "Rajeshwar Kulkarni" -> "Rajeshwar K."; single names are returned unchanged. */
export function formatShortName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0]!;
  const lastInitial = Array.from(parts[parts.length - 1]!)[0] ?? '';
  return `${parts[0]} ${lastInitial.toUpperCase()}.`;
}
