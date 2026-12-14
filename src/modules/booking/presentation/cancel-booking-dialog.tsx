'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatInrFromPaise } from '@/shared/utils/format';

interface Preview {
  feePaise: number;
  refundPaise: number;
  free: boolean;
  allowed: boolean;
  reasonCode: string;
  freeCancelHours: number;
  feePercent: number;
}

/**
 * Customer cancel confirmation that states the cost BEFORE cancelling (GET /api/bookings/:id/cancel-preview).
 * The server recomputes the fee at the moment of cancelling, so a preview that is a few minutes old can only
 * differ if the free window ended meanwhile.
 */
export function CancelBookingDialog({
  bookingId,
  onClose,
  onCancelled,
}: {
  bookingId: string | null;
  onClose: () => void;
  onCancelled: () => void;
}) {
  // Keyed by booking: every opening starts from a fresh loading state
  return bookingId ? (
    <CancelDialogBody
      key={bookingId}
      bookingId={bookingId}
      onClose={onClose}
      onCancelled={onCancelled}
    />
  ) : null;
}

function CancelDialogBody({
  bookingId,
  onClose,
  onCancelled,
}: {
  bookingId: string;
  onClose: () => void;
  onCancelled: () => void;
}) {
  const t = useTranslations('bookingPolicy');
  const tCommon = useTranslations('booking');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch(`/api/bookings/${bookingId}/cancel-preview`, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error('preview');
        return (await res.json()) as { preview: Preview };
      })
      .then((d) => {
        if (!live) return;
        setPreview(d.preview);
        setState('ready');
      })
      .catch(() => live && setState('error'));
    return () => {
      live = false;
    };
  }, [bookingId]);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/bookings/${bookingId}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(data?.error?.message ?? t('cancelError'));
        return;
      }
      onCancelled();
    } catch {
      setError(t('cancelError'));
    } finally {
      setBusy(false);
    }
  }

  function message(p: Preview): string {
    if (!p.allowed) {
      return p.reasonCode === 'TRIP_STARTED'
        ? t('cancelBlockedTrip')
        : p.reasonCode === 'AFTER_START'
          ? t('cancelBlockedAfterStart')
          : t('cancelBlockedClosed');
    }
    if (p.feePaise > 0) {
      return t('cancelFeeNotice', {
        fee: formatInrFromPaise(p.feePaise),
        percent: p.feePercent,
        hours: p.freeCancelHours,
        refund: formatInrFromPaise(p.refundPaise),
      });
    }
    return p.refundPaise > 0
      ? t('cancelFreeRefund', { refund: formatInrFromPaise(p.refundPaise) })
      : t('cancelFreeNotice');
  }

  const canConfirm = state === 'ready' && preview?.allowed === true && !busy;

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tCommon('confirmCancelTitle')}</DialogTitle>
          <DialogDescription>{tCommon('confirmCancelDesc')}</DialogDescription>
        </DialogHeader>
        <p
          className="rounded-lg border border-border bg-background p-3 text-sm"
          data-testid="cancel-preview-text"
          data-fee-paise={preview?.feePaise ?? ''}
          aria-live="polite"
        >
          {state === 'loading'
            ? t('cancelPreviewLoading')
            : state === 'error' || !preview
              ? t('cancelPreviewError')
              : message(preview)}
        </p>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {t('cancelKeep')}
          </Button>
          <Button variant="destructive" disabled={!canConfirm} onClick={confirm}>
            {preview && preview.feePaise > 0
              ? t('cancelConfirmFee', { fee: formatInrFromPaise(preview.feePaise) })
              : tCommon('confirmCancelButton')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Cancel button + dialog for the booking detail page. */
export function CancelBookingButton({
  bookingId,
  onCancelled,
}: {
  bookingId: string;
  onCancelled?: () => void;
}) {
  const t = useTranslations('bookingPolicy');
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-testid="detail-cancel-button"
        onClick={() => setOpen(true)}
      >
        {t('cancelButton')}
      </Button>
      <CancelBookingDialog
        bookingId={open ? bookingId : null}
        onClose={() => setOpen(false)}
        onCancelled={() => {
          setOpen(false);
          onCancelled?.();
        }}
      />
    </>
  );
}
