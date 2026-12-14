'use client';

import { useState } from 'react';
import { Banknote, CheckCircle2, CreditCard, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { formatInrFromPaise } from '@/shared/utils/format';

export interface RazorpaySuccess {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}
interface RazorpayInstance {
  open(): void;
  on(event: 'payment.failed', cb: (resp: { error?: { description?: string } }) => void): void;
}
interface RazorpayOptions {
  key: string;
  order_id: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  prefill?: { name?: string; contact?: string; email?: string };
  theme?: { color: string };
  modal?: { ondismiss?: () => void };
  handler: (resp: RazorpaySuccess) => void;
}
declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => RazorpayInstance;
  }
}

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

export function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-razorpay-checkout]');
    const script = existing ?? document.createElement('script');
    script.addEventListener('load', () => resolve(Boolean(window.Razorpay)));
    script.addEventListener('error', () => resolve(false));
    if (!existing) {
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.dataset.razorpayCheckout = '1';
      document.body.appendChild(script);
    }
  });
}

export interface PaymentCheckoutPanelProps {
  paymentId: string;
  status: string;
  provider: string;
  amountPaise: number;
  paymentRef: string;
  providerPaymentId: string | null;
  onlineAvailable: boolean;
  mode: 'test' | 'live';
}

const PAID = ['CAPTURED', 'REFUND_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED'];

/**
 * Lets the customer pay for a completed trip either online (Razorpay Checkout) or in cash.
 * Online: the server creates/validates the order and the amount; the browser only opens the gateway;
 * a payment counts as paid only after the server verifies Razorpay's signature (or the webhook confirms).
 * Cash: the payment completes only when the DRIVER confirms receipt.
 */
export function PaymentCheckoutPanel(props: PaymentCheckoutPanelProps) {
  const { paymentId, status, provider, amountPaise, paymentRef, onlineAvailable, mode } = props;
  const t = useTranslations('payment');
  const router = useRouter();
  const [busy, setBusy] = useState<null | 'online' | 'cash' | 'verify'>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const amount = formatInrFromPaise(amountPaise);

  if (PAID.includes(status)) {
    return (
      <section
        data-testid="payment-complete"
        className="rounded-xl border border-border bg-surface-white p-4 flex items-start gap-3"
      >
        <CheckCircle2 className="h-5 w-5 text-success shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-0.5">
          <p className="font-heading text-base font-bold text-primary">{t('paidTitle')}</p>
          <p className="text-sm text-muted-foreground">
            {t('methodLabel')}: {provider === 'cash' ? t('methodCash') : t('methodOnline')}
          </p>
        </div>
      </section>
    );
  }

  async function post(path: string, body?: unknown): Promise<Response> {
    return fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async function verify(resp: RazorpaySuccess) {
    setBusy('verify');
    setError(null);
    try {
      const res = await post(`/api/payments/${paymentId}/verify`, {
        providerOrderId: resp.razorpay_order_id,
        providerPaymentId: resp.razorpay_payment_id,
        providerSignature: resp.razorpay_signature,
      });
      if (!res.ok) {
        setError(t('verifyFailed'));
        return;
      }
      setInfo(t('paymentSuccess'));
      router.refresh();
    } catch {
      setError(t('verifyFailed'));
    } finally {
      setBusy(null);
    }
  }

  async function payOnline() {
    setBusy('online');
    setError(null);
    setInfo(null);
    try {
      const res = await post(`/api/payments/${paymentId}/checkout`);
      const data = (await res.json().catch(() => null)) as CheckoutResponse | null;
      if (!res.ok || !data?.checkout) {
        setError(data?.error?.message ?? t('errorGeneric'));
        setBusy(null);
        return;
      }
      const c = data.checkout;
      if (c.provider !== 'razorpay' || !c.keyId || !c.orderId) {
        setError(t('onlineUnavailable'));
        setBusy(null);
        return;
      }
      if (!(await loadRazorpayScript()) || !window.Razorpay) {
        setError(t('checkoutLoadFailed'));
        setBusy(null);
        return;
      }
      const rzp = new window.Razorpay({
        key: c.keyId,
        order_id: c.orderId,
        amount: c.amountPaise,
        currency: c.currency,
        name: 'DriverSetu',
        description: c.paymentRef,
        prefill: c.prefill,
        theme: { color: '#102746' },
        modal: { ondismiss: () => setBusy(null) },
        handler: (r) => void verify(r),
      });
      rzp.on('payment.failed', (r) => {
        setError(r.error?.description ?? t('paymentFailedMsg'));
        setBusy(null);
      });
      rzp.open();
    } catch (err) {
      console.error('[payment] online checkout failed to start', err);
      setError(t('errorGeneric'));
      setBusy(null);
    }
  }

  async function payCash() {
    setBusy('cash');
    setError(null);
    setInfo(null);
    try {
      const res = await post(`/api/payments/${paymentId}/cash`);
      const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (!res.ok) {
        setError(data?.error?.message ?? t('errorGeneric'));
        return;
      }
      router.refresh();
    } catch {
      setError(t('errorGeneric'));
    } finally {
      setBusy(null);
    }
  }

  const cashChosen = provider === 'cash';
  const working = busy !== null;

  return (
    <section
      data-testid="payment-options"
      className="rounded-xl border border-border bg-surface-white p-4 flex flex-col gap-4"
    >
      <h2 className="font-heading text-lg font-bold text-primary">{t('chooseMethodTitle')}</h2>

      {error ? (
        <div
          role="alert"
          className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          <p className="font-semibold">{t('failedTitle')}</p>
          <p>{error}</p>
          <p className="mt-1 text-xs">{t('failedHelp')}</p>
        </div>
      ) : null}
      {info ? (
        <p role="status" className="rounded-lg bg-[#bfffd9] px-3 py-2 text-sm text-[#003822]">
          {info}
        </p>
      ) : null}
      {busy === 'verify' ? (
        <p role="status" className="text-sm text-muted-foreground flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          {t('verifying')}
        </p>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-lg border border-border bg-background p-4 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-primary" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-primary">{t('payOnlineTitle')}</h3>
          </div>
          <p className="text-sm text-muted-foreground">{t('payOnlineDesc')}</p>
          {onlineAvailable && mode === 'test' ? (
            <p className="text-xs text-muted-foreground">{t('testModeNotice')}</p>
          ) : null}
          {!onlineAvailable ? (
            <p className="text-xs text-destructive">{t('onlineUnavailable')}</p>
          ) : null}
          <Button
            onClick={payOnline}
            disabled={working || !onlineAvailable}
            data-testid="pay-online-btn"
            className="mt-auto"
          >
            {busy === 'online' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : null}
            <span>{cashChosen ? t('payOnlineInstead') : t('payOnlineButton', { amount })}</span>
          </Button>
        </div>

        <div
          className={
            cashChosen
              ? 'rounded-lg border-2 border-primary bg-background p-4 flex flex-col gap-3'
              : 'rounded-lg border border-border bg-background p-4 flex flex-col gap-3'
          }
        >
          <div className="flex items-center gap-2">
            <Banknote className="h-5 w-5 text-primary" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-primary">
              {cashChosen ? t('cashChosenTitle') : t('payCashTitle')}
            </h3>
          </div>
          <p className="text-sm text-muted-foreground">
            {cashChosen ? t('cashChosenDesc', { amount }) : t('payCashDesc', { amount })}
          </p>
          {!cashChosen ? (
            <Button
              variant="outline"
              onClick={payCash}
              disabled={working}
              data-testid="pay-cash-btn"
              className="mt-auto"
            >
              {busy === 'cash' ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              <span>{t('payCashButton')}</span>
            </Button>
          ) : (
            <p className="text-xs font-semibold text-primary" data-testid="cash-awaiting">
              {t('cashAwaiting')}
            </p>
          )}
        </div>
      </div>
      <p dir="ltr" className="text-xs text-muted-foreground font-mono tabular-nums text-start">
        {paymentRef}
      </p>
    </section>
  );
}
