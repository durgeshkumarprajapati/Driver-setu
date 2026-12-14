'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatInrFromPaise } from '@/shared/utils/format';

interface NoShowStatus {
  reporter: 'DRIVER' | 'CUSTOMER';
  allowed: boolean;
  reasonCode: string;
  availableAtISO: string | null;
  remainingMinutes: number;
  feePaise: number;
  feePercent: number;
}

/**
 * "The other party did not show up" action. Rendered only when GET /api/bookings/:id/no-show says a report
 * is allowed right now (the rules and waiting time are enforced server-side again on submit). Re-checks
 * itself when the waiting time ends.
 */
export function NoShowReportButton({
  bookingId,
  onDone,
}: {
  bookingId: string;
  onDone?: () => void;
}) {
  const t = useTranslations('bookingPolicy');
  const router = useRouter();
  const [status, setStatus] = useState<NoShowStatus | null>(null);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    fetch(`/api/bookings/${bookingId}/no-show`, { cache: 'no-store' })
      .then((res) => (res.ok ? (res.json() as Promise<NoShowStatus>) : null))
      .then((data) => live && setStatus(data))
      .catch(() => live && setStatus(null));
    return () => {
      live = false;
    };
  }, [bookingId, tick]);

  // Become visible the moment the waiting time is over
  useEffect(() => {
    if (!status || status.allowed || status.reasonCode !== 'WAIT_NOT_ELAPSED') return;
    if (!status.availableAtISO) return;
    const ms = new Date(status.availableAtISO).getTime() - Date.now() + 1000;
    if (ms <= 0 || ms > 24 * 60 * 60 * 1000) return;
    const id = setTimeout(() => setTick((n) => n + 1), ms);
    return () => clearTimeout(id);
  }, [status]);

  if (!status?.allowed) return null;

  const byDriver = status.reporter === 'DRIVER';

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/bookings/${bookingId}/no-show`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(note.trim() ? { note: note.trim() } : {}),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(data?.error?.message ?? t('noShowError'));
        return;
      }
      setOpen(false);
      setStatus(null);
      onDone?.();
      router.refresh();
    } catch {
      setError(t('noShowError'));
    } finally {
      setBusy(false);
    }
  }

  const consequence = byDriver
    ? status.feePaise > 0
      ? t('noShowConsequenceCustomerFee', {
          fee: formatInrFromPaise(status.feePaise),
          percent: status.feePercent,
        })
      : t('noShowConsequenceCustomerNoFee')
    : t('noShowConsequenceDriver');

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-testid="no-show-report-button"
        onClick={() => setOpen(true)}
      >
        {byDriver ? t('noShowCustomerButton') : t('noShowDriverButton')}
      </Button>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {byDriver ? t('noShowTitleCustomer') : t('noShowTitleDriver')}
            </DialogTitle>
            <DialogDescription data-testid="no-show-consequence">{consequence}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <label htmlFor={`no-show-note-${bookingId}`} className="text-sm font-medium">
              {t('noShowNoteLabel')}
            </label>
            <textarea
              id={`no-show-note-${bookingId}`}
              value={note}
              maxLength={500}
              rows={3}
              onChange={(e) => setNote(e.target.value)}
              className="w-full rounded-lg border border-input bg-surface-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-2 pt-2">
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              {t('noShowBack')}
            </Button>
            <Button variant="destructive" onClick={submit} disabled={busy}>
              {t('noShowConfirm')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
