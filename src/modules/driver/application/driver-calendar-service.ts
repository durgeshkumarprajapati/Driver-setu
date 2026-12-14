import { z } from 'zod';
import {
  addDaysToKey,
  isValidDayKey,
  istDayKey,
  istDayStart,
  weekStartKey,
} from '@/modules/driver/domain/driver-calendar';
import { getDriverCalendarForUser } from '@/modules/driver/infrastructure/driver-calendar-repository';

export { getDriverCalendarForUser as getDriverCalendar };

/** `from` / `to`: ISO-8601 instants or YYYY-MM-DD (an IST day). */
export const calendarRangeSchema = z
  .object({
    from: z.string().trim().min(8).max(40),
    to: z.string().trim().min(8).max(40),
  })
  .strict();

export function parseRangeBound(value: string): Date {
  return isValidDayKey(value) ? istDayStart(value) : new Date(value);
}

/** Resolve the `?week=` page parameter to the Monday (IST) of that week; invalid/missing => this week. */
export function resolveWeekStart(week: string | undefined, now: Date = new Date()): string {
  const key = week && isValidDayKey(week) ? week : istDayKey(now);
  return weekStartKey(key);
}

export function weekRange(weekStart: string): { from: Date; to: Date } {
  return { from: istDayStart(weekStart), to: istDayStart(addDaysToKey(weekStart, 7)) };
}
