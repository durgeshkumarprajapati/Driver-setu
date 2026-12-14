'use client';

import { useState } from 'react';
import { Banknote, CheckCircle2, Clock } from 'lucide-react';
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

const PAID = ['CAPTURED', 'REFUND_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED'];

export interface DriverCashCardProps {
  tripId: string;
  customerName: string;
  payment: { status: string; provider: string; amountPaise: number } | null;
}

/** Driver's payment status for a completed trip, with the cash-received confirmation when the customer chose cash. */
export function DriverCashCard({ tripId, customerName, payment }: DriverCashCardProps) {
  const t = useTranslations('payment');
  const tCommon = useTranslations('common');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/driver/trips/${tripId}/cash-received`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? t('errorGeneric'));
        return;
      }
      setOpen(false);
      router.refresh();
    } catch {
      setError(t('errorGeneric'));
    } finally {
      setBusy(false);
    }
  }

  const box = 'rounded-xl border border-border bg-surface-white p-4 flex items-start gap-3';

  if (!payment) {
    return (
      <section data-testid="driver-payment-waiting" className={box}>
        <Clock className="h-5 w-5 text-muted-foreground shrink-0 mt-0.5" aria-hidden="true" />
        <p className="text-sm text-muted-foreground">{t('driverWaiting')}</p>
      </section>
    );
  }

  const amount = formatInrFromPaise(payment.amountPaise);

  if (PAID.includes(payment.status)) {
    return (
      <section data-testid="driver-payment-paid" className={box}>
        <CheckCircle2 className="h-5 w-5 text-success shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <p className="text-sm font-semibold text-primary">{t('driverPaidTitle', { amount })}</p>
          <p className="text-xs text-muted-foreground">
            {t('methodLabel')}: {payment.provider === 'cash' ? t('methodCash') : t('methodOnline')}
          </p>
        </div>
      </section>
    );
  }

  if (payment.provider !== 'cash') {
    return (
      <section data-testid="driver-payment-online-pending" className={box}>
        <Clock className="h-5 w-5 text-muted-foreground shrink-0 mt-0.5" aria-hidden="true" />
        <p className="text-sm text-muted-foreground">{t('driverOnlinePending', { amount })}</p>
      </section>
    );
  }

  return (
    <section
      data-testid="driver-cash-collect"
      className="rounded-xl border-2 border-accent bg-surface-white p-4 flex flex-col gap-3"
    >
      <div className="flex items-start gap-3">
        <Banknote className="h-5 w-5 text-primary shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <p className="font-heading text-base font-bold text-primary">
            {t('driverCollectTitle', { amount })}
          </p>
          <p className="text-sm text-muted-foreground">
            {t('driverCollectDesc', { customer: customerName })}
          </p>
        </div>
      </div>
      <Button onClick={() => setOpen(true)} data-testid="confirm-cash-btn">
        {t('driverConfirmButton')}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('driverConfirmTitle', { amount })}</DialogTitle>
            <DialogDescription>{t('driverConfirmDesc')}</DialogDescription>
          </DialogHeader>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-2 pt-2">
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              {tCommon('cancel')}
            </Button>
            <Button onClick={confirm} disabled={busy} data-testid="confirm-cash-final-btn">
              {t('driverConfirmFinal')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
