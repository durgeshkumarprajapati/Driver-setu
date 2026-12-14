'use client';

import { useState } from 'react';
import { CreditCard, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';

export function CustomerTripPaymentAction({ tripId }: { tripId: string }) {
  const t = useTranslations('payment');
  const router = useRouter();
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleInitiate() {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/payments/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tripId, idempotencyKey }),
      });
      const data = (await res.json().catch(() => null)) as {
        payment?: { id: string };
        error?: { message?: string };
      } | null;

      if (!res.ok || !data?.payment) {
        setErrorMsg(data?.error?.message ?? t('errorGeneric'));
        return;
      }

      router.push(`/customer/payments/${data.payment.id}`);
      router.refresh();
    } catch {
      setErrorMsg(t('errorGeneric'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-3">
      <p className="text-xs text-muted-foreground">{t('demoPricingNotice')}</p>
      {errorMsg ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive-container px-3 py-2 text-sm text-[#68000b]"
        >
          {errorMsg}
        </div>
      ) : null}
      <Button disabled={busy} onClick={handleInitiate} data-testid="initiate-payment-btn">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />}
        <span>{busy ? t('initiating') : t('initiatePayment')}</span>
      </Button>
    </div>
  );
}
