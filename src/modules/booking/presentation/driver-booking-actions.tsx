'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { NoShowReportButton } from '@/modules/booking/presentation/no-show-report';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

/** Actions on a driver's ACCEPTED booking before the trip starts: report a no-show, or cancel. */
export function DriverBookingActions({
  bookingId,
  onChanged,
}: {
  bookingId: string;
  onChanged?: () => void;
}) {
  const t = useTranslations('bookingPolicy');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [strike, setStrike] = useState<{ strike: boolean; hours: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function openDialog() {
    setError(null);
    setStrike(null);
    setOpen(true);
    try {
      const res = await fetch(`/api/driver/bookings/${bookingId}/cancel`, { cache: 'no-store' });
      if (res.ok) {
        const d = (await res.json()) as { preview: { strike: boolean; freeCancelHours: number } };
        setStrike({ strike: d.preview.strike, hours: d.preview.freeCancelHours });
      }
    } catch {
      /* the server decides on submit; the dialog just shows the neutral text */
    }
  }

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/driver/bookings/${bookingId}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(data?.error?.message ?? t('driverCancelError'));
        return;
      }
      setOpen(false);
      onChanged?.();
      router.refresh();
    } catch {
      setError(t('driverCancelError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="driver-booking-actions">
      <NoShowReportButton bookingId={bookingId} onDone={onChanged} />
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-testid="driver-cancel-button"
        onClick={openDialog}
      >
        {t('driverCancelButton')}
      </Button>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('driverCancelTitle')}</DialogTitle>
            <DialogDescription>
              {strike?.strike
                ? t('driverCancelDescStrike', { hours: strike.hours })
                : t('driverCancelDescNoStrike')}
            </DialogDescription>
          </DialogHeader>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-2 pt-2">
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              {t('driverCancelKeep')}
            </Button>
            <Button variant="destructive" onClick={confirm} disabled={busy}>
              {t('driverCancelConfirm')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
