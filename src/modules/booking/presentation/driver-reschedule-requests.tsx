'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CalendarClock } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RESCHEDULE_NOTE_MAX } from '@/modules/booking/domain/reschedule-rules';
import type { DriverRescheduleItemDto } from '@/modules/booking/application/reschedule-service';

type ApiError = { error?: { message?: string } };

/**
 * Pending customer reschedule requests for the signed-in driver, each with a live conflict warning
 * (the same validation the approval runs) and Approve / Reject actions. Self-contained.
 */
export function DriverRescheduleRequests() {
  const t = useTranslations('reschedule');
  const locale = useLocale();
  const router = useRouter();
  const [items, setItems] = useState<DriverRescheduleItemDto[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const when = (iso: string) =>
    new Intl.DateTimeFormat(locale, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'Asia/Kolkata',
    }).format(new Date(iso));

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/driver/reschedule', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as { requests: DriverRescheduleItemDto[] };
        setItems(data.requests);
      }
    } catch {
      /* keep the previous list */
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const poll = () =>
      fetch('/api/driver/reschedule', { cache: 'no-store' })
        .then(async (res) => {
          if (!res.ok || cancelled) return;
          const data = (await res.json()) as { requests: DriverRescheduleItemDto[] };
          if (!cancelled) setItems(data.requests);
        })
        .catch(() => undefined);
    void poll();
    const timer = setInterval(() => void poll(), 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  async function respond(id: string, decision: 'APPROVE' | 'REJECT') {
    setBusyId(id);
    setError(null);
    try {
      const note = notes[id]?.trim();
      const res = await fetch(`/api/driver/reschedule/${encodeURIComponent(id)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, ...(note ? { note } : {}) }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as ApiError | null;
        setError(data?.error?.message ?? t('errorGeneric'));
      } else {
        router.refresh();
      }
      await load();
    } catch {
      setError(t('errorGeneric'));
    } finally {
      setBusyId(null);
    }
  }

  if (!items || items.length === 0) return null;

  return (
    <section
      aria-label={t('driverTitle')}
      data-testid="driver-reschedule-requests"
      className="flex flex-col gap-2"
    >
      <h2 className="flex items-center gap-2 font-heading text-lg font-bold text-primary">
        <CalendarClock className="h-5 w-5" aria-hidden="true" />
        {t('driverTitle')}
      </h2>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {items.map((r) => (
        <article
          key={r.id}
          data-testid={`reschedule-request-${r.bookingRef}`}
          className="flex flex-col gap-3 rounded-2xl border-2 border-accent bg-surface-white p-4"
        >
          <div className="min-w-0 space-y-1">
            <p className="font-mono text-xs tabular-nums text-muted-foreground">{r.bookingRef}</p>
            <h3 className="break-words font-heading text-base font-bold text-primary">
              {r.customerName}
            </h3>
            <p className="text-sm tabular-nums text-muted-foreground">
              {t('currentSlot')}: {when(r.currentStartAt)}
            </p>
            <p className="text-sm font-semibold tabular-nums text-primary">
              {t('requestedSlot')}: {when(r.newStartAt)}
            </p>
            {r.reason ? (
              <p className="break-words text-sm text-muted-foreground">
                {t('customerReason', { reason: r.reason })}
              </p>
            ) : null}
          </div>
          {r.feasible ? (
            <p className="text-sm font-semibold text-success" data-testid="reschedule-feasible">
              {t('noConflict')}
            </p>
          ) : (
            <p
              role="alert"
              data-testid="reschedule-conflict-warning"
              className="flex items-start gap-2 rounded-lg bg-destructive/10 p-2 text-sm text-destructive"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="break-words">
                {t('conflictWarning')} {r.violation?.message}
              </span>
            </p>
          )}
          <div className="space-y-1.5">
            <label htmlFor={`rs-note-${r.id}`} className="text-sm font-semibold text-primary">
              {t('noteLabel')}
            </label>
            <Input
              id={`rs-note-${r.id}`}
              type="text"
              maxLength={RESCHEDULE_NOTE_MAX}
              value={notes[r.id] ?? ''}
              onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busyId === r.id}
              onClick={() => respond(r.id, 'REJECT')}
              data-testid="reschedule-reject-btn"
            >
              {t('reject')}
            </Button>
            <Button
              type="button"
              disabled={busyId === r.id}
              onClick={() => respond(r.id, 'APPROVE')}
              data-testid="reschedule-approve-btn"
            >
              {t('approve')}
            </Button>
          </div>
        </article>
      ))}
    </section>
  );
}
