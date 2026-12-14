import { AlertTriangle, CalendarClock, ChevronLeft, ChevronRight } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import {
  addDaysToKey,
  istDayKey,
  istDayStart,
  itemsOnDay,
  weekDayKeys,
  type BookingPhase,
  type CalendarConflict,
} from '@/modules/driver/domain/driver-calendar';
import type { DriverCalendarDto } from '@/modules/driver/infrastructure/driver-calendar-repository';
import { cn } from '@/shared/utils/cn';

const PHASE_STYLE: Record<BookingPhase, string> = {
  REQUESTED: 'border-accent bg-accent/10',
  ACCEPTED: 'border-primary bg-primary-container',
  IN_PROGRESS: 'border-success bg-success/10',
  COMPLETED: 'border-border bg-background',
};

const TZ = 'Asia/Kolkata';

interface DriverCalendarViewProps {
  calendar: DriverCalendarDto;
  /** Monday (IST) of the displayed week, YYYY-MM-DD. */
  weekStart: string;
}

/**
 * Week calendar: an agenda list on phones, a 7-column grid on lg+. Colour is never the only signal:
 * every window and booking carries a text label. Day bucketing is Asia/Kolkata on the server.
 */
export function DriverCalendarView({ calendar, weekStart }: DriverCalendarViewProps) {
  const t = useTranslations('driverCalendar');
  const locale = useLocale();

  const timeFmt = new Intl.DateTimeFormat(locale, {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: TZ,
  });
  const dateTimeFmt = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: TZ,
  });
  const dayFmt = new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC', // the key is already an IST calendar date; render it as-is
  });
  const range = (startIso: string, endIso: string) => {
    const s = new Date(startIso);
    const e = new Date(endIso);
    return istDayKey(s) === istDayKey(e)
      ? `${timeFmt.format(s)} – ${timeFmt.format(e)}`
      : `${dateTimeFmt.format(s)} – ${dateTimeFmt.format(e)}`;
  };

  const days = weekDayKeys(weekStart);
  const todayKey = istDayKey(new Date());
  const prevWeek = addDaysToKey(weekStart, -7);
  const nextWeek = addDaysToKey(weekStart, 7);
  const weekLabel = `${dayFmt.format(new Date(`${days[0]}T00:00:00Z`))} – ${dayFmt.format(new Date(`${days[6]}T00:00:00Z`))}`;

  const phaseLabel: Record<BookingPhase, string> = {
    REQUESTED: t('phaseRequested'),
    ACCEPTED: t('phaseAccepted'),
    IN_PROGRESS: t('phaseInProgress'),
    COMPLETED: t('phaseCompleted'),
  };

  const conflictText = (c: CalendarConflict) => {
    switch (c.kind) {
      case 'UNAVAILABLE_OVER_BOOKING':
        return {
          title: t('conflictUnavailableTitle', { ref: c.bookingRef }),
          action: t('conflictUnavailableAction'),
        };
      case 'BOOKING_NOT_COVERED':
        return {
          title: t('conflictNotCoveredTitle', { ref: c.bookingRef }),
          action: t('conflictNotCoveredAction'),
        };
      default:
        return {
          title: t('conflictRescheduleTitle', {
            ref: c.bookingRef,
            other: c.otherBookingRef ?? '',
          }),
          action: t('conflictRescheduleAction'),
        };
    }
  };

  const pendingByBooking = new Map(calendar.pendingReschedules.map((p) => [p.bookingId, p]));

  return (
    <div className="flex flex-col gap-4" data-testid="driver-calendar">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          className="font-heading text-lg font-bold text-primary"
          data-testid="calendar-week-label"
        >
          {weekLabel}
        </h2>
        <nav aria-label={t('weekNavAria')} className="flex items-center gap-2">
          <Link
            href={`/driver/calendar?week=${prevWeek}`}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-border bg-surface-white px-3 text-sm font-semibold text-primary"
          >
            <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
            {t('prevWeek')}
          </Link>
          <Link
            href="/driver/calendar"
            className="inline-flex min-h-11 items-center rounded-lg border border-border bg-surface-white px-3 text-sm font-semibold text-primary"
          >
            {t('today')}
          </Link>
          <Link
            href={`/driver/calendar?week=${nextWeek}`}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-border bg-surface-white px-3 text-sm font-semibold text-primary"
          >
            {t('nextWeek')}
            <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
          </Link>
        </nav>
      </div>

      <section
        aria-label={t('conflictsTitle')}
        data-testid="calendar-conflicts"
        className={cn(
          'rounded-xl border p-4',
          calendar.conflicts.length > 0
            ? 'border-destructive bg-destructive/5'
            : 'border-border bg-surface-white'
        )}
      >
        <h3 className="flex items-center gap-2 font-heading text-base font-bold text-primary">
          <AlertTriangle
            className={cn(
              'h-5 w-5',
              calendar.conflicts.length > 0 ? 'text-destructive' : 'text-muted-foreground'
            )}
            aria-hidden="true"
          />
          {t('conflictsTitle')}
        </h3>
        {calendar.conflicts.length === 0 ? (
          <p className="mt-1 text-sm text-muted-foreground">{t('noConflicts')}</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {calendar.conflicts.map((c) => {
              const text = conflictText(c);
              return (
                <li
                  key={`${c.kind}-${c.bookingId}-${c.windowId ?? c.otherBookingId ?? ''}`}
                  className="rounded-lg bg-surface-white p-3 text-sm"
                >
                  <p className="font-semibold text-primary break-words">{text.title}</p>
                  <p className="tabular-nums text-muted-foreground">{range(c.startAt, c.endAt)}</p>
                  <p className="mt-1 break-words">{text.action}</p>
                  <a
                    href={`#booking-${c.bookingId}`}
                    className="mt-1 inline-block font-semibold text-primary underline"
                  >
                    {t('viewBooking')}
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <ul aria-label={t('legendTitle')} className="flex flex-wrap gap-2 text-xs">
        <li className="rounded-full border border-success bg-success/10 px-2.5 py-1">
          {t('windowAvailable')}
        </li>
        <li className="rounded-full border border-destructive bg-destructive/10 px-2.5 py-1">
          {t('windowUnavailable')}
        </li>
        {(['REQUESTED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED'] as const).map((p) => (
          <li key={p} className={cn('rounded-full border px-2.5 py-1', PHASE_STYLE[p])}>
            {phaseLabel[p]}
          </li>
        ))}
      </ul>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-7">
        {days.map((day) => {
          const dayStartMs = istDayStart(day).getTime();
          const windows = itemsOnDay(calendar.availability, day);
          const bookings = itemsOnDay(calendar.bookings, day);
          const moves = calendar.pendingReschedules.filter(
            (p) =>
              p.newStartAt >= new Date(dayStartMs).toISOString() &&
              Date.parse(p.newStartAt) < dayStartMs + 24 * 60 * 60 * 1000
          );
          const isEmpty = windows.length === 0 && bookings.length === 0 && moves.length === 0;
          return (
            <section
              key={day}
              data-testid={`calendar-day-${day}`}
              aria-label={dayFmt.format(new Date(`${day}T00:00:00Z`))}
              className={cn(
                'min-w-0 rounded-xl border bg-surface-white p-3',
                day === todayKey ? 'border-primary' : 'border-border'
              )}
            >
              <h3 className="text-sm font-bold text-primary">
                {dayFmt.format(new Date(`${day}T00:00:00Z`))}
                {day === todayKey ? ` · ${t('today')}` : ''}
              </h3>
              {isEmpty ? (
                <p className="mt-2 text-xs text-muted-foreground">{t('emptyDay')}</p>
              ) : null}
              <ul className="mt-2 space-y-2">
                {windows.map((w) => (
                  <li
                    key={w.id}
                    className={cn(
                      'rounded-lg border px-2 py-1.5 text-xs',
                      w.status === 'AVAILABLE'
                        ? 'border-success bg-success/10'
                        : 'border-destructive bg-destructive/10'
                    )}
                  >
                    <span className="font-semibold">
                      {w.status === 'AVAILABLE' ? t('windowAvailable') : t('windowUnavailable')}
                    </span>
                    <span className="block tabular-nums">{range(w.startAt, w.endAt)}</span>
                    {w.note ? <span className="block break-words">{w.note}</span> : null}
                  </li>
                ))}
                {bookings.map((b) => {
                  const pendingMove = pendingByBooking.get(b.id);
                  return (
                    <li
                      key={b.id}
                      id={`booking-${b.id}`}
                      data-testid={`calendar-booking-${b.bookingRef}`}
                      className={cn(
                        'scroll-mt-24 rounded-lg border-2 px-2 py-1.5 text-xs',
                        PHASE_STYLE[b.phase]
                      )}
                    >
                      <span className="font-semibold">{phaseLabel[b.phase]}</span>
                      <span className="block tabular-nums" data-testid="calendar-booking-time">
                        {range(b.startAt, b.endAt)}
                      </span>
                      <span className="block break-words font-semibold text-primary">
                        {b.customerFirstName}
                      </span>
                      <span className="block break-words">
                        {b.pickupArea}, {b.pickupCity}
                      </span>
                      {b.vehicle ? <span className="block break-words">{b.vehicle}</span> : null}
                      {b.paymentPreference ? (
                        <span className="block">
                          {b.paymentPreference === 'CASH' ? t('payCash') : t('payOnline')}
                        </span>
                      ) : null}
                      <span className="block font-mono text-[11px] text-muted-foreground">
                        {b.bookingRef}
                      </span>
                      {pendingMove ? (
                        <span className="mt-1 flex items-start gap-1 font-semibold text-accent-foreground">
                          <CalendarClock
                            className="mt-0.5 h-3.5 w-3.5 shrink-0"
                            aria-hidden="true"
                          />
                          {t('pendingMove', {
                            when: dateTimeFmt.format(new Date(pendingMove.newStartAt)),
                          })}
                        </span>
                      ) : null}
                    </li>
                  );
                })}
                {moves
                  .filter((p) => !bookings.some((b) => b.id === p.bookingId))
                  .map((p) => (
                    <li
                      key={p.id}
                      className="rounded-lg border border-dashed border-accent px-2 py-1.5 text-xs"
                    >
                      <span className="font-semibold">{t('proposedSlot')}</span>
                      <span className="block tabular-nums">{range(p.newStartAt, p.newEndAt)}</span>
                      <span className="block font-mono text-[11px]">{p.bookingRef}</span>
                    </li>
                  ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
