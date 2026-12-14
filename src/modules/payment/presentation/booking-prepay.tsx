'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { loadRazorpayScript } from '@/modules/payment/presentation/payment-checkout-panel';

export interface PrepayMessages {
  unavailable: string;
  loadFailed: string;
  generic: string;
  verifyFailed: string;
  paymentFailed: string;
}

export type PrepayResult =
  { status: 'paid' } | { status: 'dismissed' } | { status: 'failed'; message: string };

interface CheckoutResponse {
  checkout?: {
    provider: 'razorpay' | 'test';
    keyId: string | null;
    orderId: string | null;
    amountPaise: number;
    currency: string;
    paymentRef: string;
    prefill?: { name?: string; contact?: string; email?: string };
  };
  error?: { message?: string };
}

async function postJson(path: string, body?: unknown): Promise<Response> {
  return fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/**
 * Opens Razorpay Checkout for a booking's full-fare prepayment and resolves once it is settled.
 * The server creates the order and the amount; the browser only opens the gateway; the payment counts
 * only after the server verifies Razorpay's signature (or the webhook confirms it).
 */
export async function runPrepayCheckout(
  bookingId: string,
  msgs: PrepayMessages
): Promise<PrepayResult> {
  try {
    const res = await postJson(`/api/bookings/${bookingId}/prepay`);
    const data = (await res.json().catch(() => null)) as CheckoutResponse | null;
    if (!res.ok || !data?.checkout) {
      return { status: 'failed', message: data?.error?.message ?? msgs.generic };
    }
    const c = data.checkout;
    if (c.provider !== 'razorpay' || !c.keyId || !c.orderId) {
      return { status: 'failed', message: msgs.unavailable };
    }
    if (!(await loadRazorpayScript()) || !window.Razorpay) {
      return { status: 'failed', message: msgs.loadFailed };
    }
    const Razorpay = window.Razorpay;

    return await new Promise<PrepayResult>((resolve) => {
      const rzp = new Razorpay({
        key: c.keyId!,
        order_id: c.orderId!,
        amount: c.amountPaise,
        currency: c.currency,
        name: 'DriverSetu',
        description: c.paymentRef,
        prefill: c.prefill,
        theme: { color: '#102746' },
        modal: { ondismiss: () => resolve({ status: 'dismissed' }) },
        handler: (r) => {
          void postJson(`/api/bookings/${bookingId}/prepay/verify`, {
            providerOrderId: r.razorpay_order_id,
            providerPaymentId: r.razorpay_payment_id,
            providerSignature: r.razorpay_signature,
          })
            .then((vr) =>
              resolve(vr.ok ? { status: 'paid' } : { status: 'failed', message: msgs.verifyFailed })
            )
            .catch(() => resolve({ status: 'failed', message: msgs.verifyFailed }));
        },
      });
      rzp.on('payment.failed', (r) =>
        resolve({ status: 'failed', message: r.error?.description ?? msgs.paymentFailed })
      );
      rzp.open();
    });
  } catch {
    return { status: 'failed', message: msgs.generic };
  }
}

export function usePrepayMessages(): PrepayMessages {
  const tPay = useTranslations('payment');
  return {
    unavailable: tPay('onlineUnavailable'),
    loadFailed: tPay('checkoutLoadFailed'),
    generic: tPay('errorGeneric'),
    verifyFailed: tPay('verifyFailed'),
    paymentFailed: tPay('paymentFailedMsg'),
  };
}

/** "Pay now" for a booking whose prepayment is still open (resume after closing the gateway). */
export function PrepayNowButton({
  bookingId,
  onPaid,
  size = 'default',
}: {
  bookingId: string;
  onPaid: () => void;
  size?: 'default' | 'sm' | 'lg';
}) {
  const tBook = useTranslations('booking');
  const msgs = usePrepayMessages();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pay() {
    setBusy(true);
    setError(null);
    const r = await runPrepayCheckout(bookingId, msgs);
    setBusy(false);
    if (r.status === 'paid') onPaid();
    else if (r.status === 'failed') setError(r.message);
  }

  return (
    <div className="space-y-1.5">
      <Button type="button" size={size} disabled={busy} onClick={pay} data-testid="prepay-now-btn">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        <span>{busy ? tBook('paying') : tBook('payNow')}</span>
      </Button>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
