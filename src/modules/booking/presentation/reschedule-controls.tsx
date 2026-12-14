'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CalendarClock } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  RESCHEDULE_REASON_MAX,
  type RescheduleDto,
} from '@/modules/booking/domain/reschedule-rules';
import type { RescheduleStateDto } from '@/modules/booking/application/reschedule-service';

type ApiError = { error?: { message?: string } };

function toLocalInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Self-contained customer UI for rescheduling one booking (REQUESTED: applied immediately;
 * ACCEPTED: the driver must approve). Fetches and mutates through /api/bookings/:id/reschedule.
 */
export function RescheduleControls({ bookingId }: { bookingId: string }) {
  const t = useTranslations('reschedule');
  const locale = useLocale();
  const [state, setState] = useState<RescheduleStateDto | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [newStart, setNewStart] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const base = `/api/bookings/${encodeURIComponent(bookingId)}/reschedule`;
  const when = useCallback(
    (iso: string) =>
      new Intl.DateTimeFormat(locale, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
        timeZone: 'Asia/Kolkata',
      }).format(new Date(iso)),
    [locale]
  );

  const load = useCallback(async () => {
    try {
      const res = await fetch(base, { cache: 'no-store' });
      if (!res.ok) {
        setLoadFailed(true);
        return;
      }
      const data = (await res.json()) as { state: RescheduleStateDto };
      setState(data.state);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, [base]);

  useEffect(() => {
    let cancelled = false;
    fetch(base, { cache: 'no-store' })
      .then(async (res) => {
        if (cancelled) return;
        if (!res.ok) return setLoadFailed(true);
        const data = (await res.json()) as { state: RescheduleStateDto };
        if (!cancelled) setState(data.state);
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [base]);

  async function call(method: 'POST' | 'DELETE', body?: object): Promise<boolean> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(base, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = (await res.json().catch(() => null)) as
        (ApiError & { state?: RescheduleStateDto; applied?: boolean }) | null;
      if (!res.ok) {
        setError(
          res.status === 429 ? t('errorRateLimited') : (data?.error?.message ?? t('errorGeneric'))
        );
        await load();
        return false;
      }
      if (data?.state) setState(data.state);
      return true;
    } catch {
      setError(t('errorGeneric'));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!newStart) {
      setError(t('errorPickTime'));
      return;
    }
    const parsed = new Date(newStart);
    if (Number.isNaN(parsed.getTime())) {
      setError(t('errorPickTime'));
      return;
    }
    const wasImmediate = state?.mode === 'IMMEDIATE';
    const ok = await call('POST', {
      newStartAt: parsed.toISOString(),
      ...(reason.trim() ? { reason: reason.trim() } : {}),
    });
    if (ok) {
      setNotice(wasImmediate ? t('noticeApplied') : t('noticeRequested'));
      setNewStart('');
      setReason('');
    }
  }

  async function cancelPending() {
    if (await call('DELETE')) setNotice(t('noticeCancelled'));
  }

  if (loadFailed && !state) return null;
  if (!state) {
    return (
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {t('loading')}
      </p>
    );
  }

  const decisionLabel = (r: RescheduleDto) =>
    ({
      APPROVED: t('decisionApproved'),
      REJECTED: t('decisionRejected'),
      EXPIRED: t('decisionExpired'),
      CANCELLED: t('decisionCancelled'),
      PENDING: t('statusPending'),
    })[r.status];

  const blockedText: Record<string, string> = {
    BOOKING_NOT_RESCHEDULABLE: t('blockedStatus'),
    TRIP_STARTED: t('blockedTripStarted'),
    MAX_RESCHEDULES: t('blockedMax', { max: state.maxApproved }),
  };

  const minLocal = toLocalInputValue(new Date(state.minStartAt));

  return (
    <section
      aria-labelledby={`reschedule-h-${bookingId}`}
      data-testid="reschedule-controls"
      className="space-y-3 rounded-xl border border-border bg-surface-white p-4"
    >
      <h3
        id={`reschedule-h-${bookingId}`}
        className="flex items-center gap-2 font-heading text-base font-bold text-primary"
      >
        <CalendarClock className="h-5 w-5" aria-hidden="true" />
        {t('title')}
      </h3>
      <p className="text-sm text-muted-foreground">
        {t('currentSlot')}:{' '}
        <span className="font-semibold text-primary tabular-nums" data-testid="reschedule-current">
          {when(state.booking.scheduledStartAt)}
        </span>
      </p>

      {state.pending ? (
        <div
          data-testid="reschedule-pending"
          className="space-y-2 rounded-lg border border-accent bg-accent/10 p-3 text-sm"
        >
          <p className="font-semibold text-primary">{t('pendingTitle')}</p>
          <p className="tabular-nums">
            {t('pendingBody', { when: when(state.pending.newStartAt) })}
          </p>
          {state.pending.reason ? (
            <p className="break-words text-muted-foreground">
              {t('yourReason', { reason: state.pending.reason })}
            </p>
          ) : null}
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={cancelPending}
            data-testid="reschedule-cancel-btn"
          >
            {t('cancelRequest')}
          </Button>
        </div>
      ) : null}

      {state.last ? (
        <p data-testid="reschedule-last" className="break-words text-sm text-muted-foreground">
          <span className="font-semibold text-primary">{decisionLabel(state.last)}</span>
          {' · '}
          <span className="tabular-nums">{when(state.last.newStartAt)}</span>
          {state.last.responseNote
            ? ` · ${t('driverNote', { note: state.last.responseNote })}`
            : ''}
        </p>
      ) : null}

      {notice ? (
        <p
          role="status"
          data-testid="reschedule-notice"
          className="text-sm font-semibold text-success"
        >
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" data-testid="reschedule-error" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {state.canRequest ? (
        <form onSubmit={submit} className="space-y-3" noValidate>
          <p className="text-xs text-muted-foreground">
            {state.mode === 'IMMEDIATE' ? t('hintImmediate') : t('hintApproval')}{' '}
            {t('hintDuration', { hours: state.booking.durationHours })}{' '}
            {t('remaining', { used: state.approvedCount, max: state.maxApproved })}
          </p>
          <div className="space-y-1.5">
            <label htmlFor={`rs-start-${bookingId}`} className="text-sm font-semibold text-primary">
              {t('newStartLabel')}
            </label>
            <Input
              id={`rs-start-${bookingId}`}
              type="datetime-local"
              min={minLocal}
              value={newStart}
              onChange={(e) => setNewStart(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor={`rs-reason-${bookingId}`}
              className="text-sm font-semibold text-primary"
            >
              {t('reasonLabel')}
            </label>
            <Input
              id={`rs-reason-${bookingId}`}
              type="text"
              maxLength={RESCHEDULE_REASON_MAX}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <Button type="submit" disabled={busy} data-testid="reschedule-submit-btn">
            {state.mode === 'IMMEDIATE' ? t('submitImmediate') : t('submitRequest')}
          </Button>
        </form>
      ) : state.blockedReason && state.blockedReason !== 'PENDING_EXISTS' ? (
        <p className="text-sm text-muted-foreground" data-testid="reschedule-blocked">
          {blockedText[state.blockedReason] ?? t('errorGeneric')}
        </p>
      ) : null}
    </section>
  );
}
