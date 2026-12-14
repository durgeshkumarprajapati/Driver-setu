import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { getEnv } from '@/shared/env';
import { AppError } from '@/shared/errors';

export interface CreateOrderResult {
  providerOrderId: string;
  amountPaise: number;
  currency: string;
}

export interface CreateRefundResult {
  providerRefundId: string;
  status: 'PENDING' | 'PROCESSED';
  /** True when the provider said the payment was already refunded and we treated that as success. */
  alreadyRefunded?: boolean;
}

/** Provider call failed. `retryable` = safe to try again later (5xx, 429, timeout, network). */
export class PaymentProviderError extends AppError {
  constructor(
    message: string,
    public readonly retryable: boolean,
    public readonly providerStatus: number | null
  ) {
    super('INTERNAL_ERROR', message, 502, { retryable, providerStatus });
    this.name = 'PaymentProviderError';
  }
}

export interface PaymentProvider {
  readonly name: 'razorpay' | 'test';
  createOrder(params: {
    amountPaise: number;
    currency: 'INR';
    receipt: string;
  }): Promise<CreateOrderResult>;
  verifyCheckoutSignature(params: {
    providerOrderId: string;
    providerPaymentId: string;
    providerSignature: string;
  }): boolean;
  verifyWebhookSignature(rawBody: string, signatureHeader: string | null): boolean;
  createRefund(params: RefundParams): Promise<CreateRefundResult>;
}

export interface RefundParams {
  providerPaymentId: string;
  /** Partial refunds are supported: any amount up to what has not been refunded yet. */
  amountPaise: number;
  reason?: string;
  /**
   * Retry guard for partial refunds. When set, the provider first checks how much of the payment is already
   * refunded; if that is at least expectedPriorRefundedPaise + amountPaise the refund was already sent (the
   * earlier response was lost) and the existing refund is returned instead of refunding twice.
   */
  expectedPriorRefundedPaise?: number;
  /** Idempotency reference sent to Razorpay as `receipt` (max 40 chars, longer is truncated). */
  receipt?: string;
  /** Extra string notes stored on the provider's refund. */
  notes?: Record<string, string>;
}

const TEST_CHECKOUT_SECRET = 'driversetu-test-payment-secret-do-not-use-in-prod';
const TEST_WEBHOOK_SECRET = 'driversetu-test-webhook-secret-do-not-use-in-prod';

function safeHmacCompare(payload: string, secret: string, providedHex: string): boolean {
  const expectedHex = createHmac('sha256', secret).update(payload).digest('hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const providedBuf = Buffer.from(providedHex, 'hex');
  if (expectedBuf.length !== providedBuf.length) return false;
  return timingSafeEqual(expectedBuf, providedBuf);
}

/**
 * Isolated test/demo payment provider for development and automated tests
 * when live Razorpay test-mode credentials are not configured.
 */
export class TestPaymentProvider implements PaymentProvider {
  public readonly name = 'test' as const;

  async createOrder(params: {
    amountPaise: number;
    currency: 'INR';
    receipt: string;
  }): Promise<CreateOrderResult> {
    return {
      providerOrderId: `order_test_${randomBytes(6).toString('hex')}`,
      amountPaise: params.amountPaise,
      currency: params.currency,
    };
  }

  verifyCheckoutSignature(params: {
    providerOrderId: string;
    providerPaymentId: string;
    providerSignature: string;
  }): boolean {
    return safeHmacCompare(
      `${params.providerOrderId}|${params.providerPaymentId}`,
      TEST_CHECKOUT_SECRET,
      params.providerSignature
    );
  }

  verifyWebhookSignature(rawBody: string, signatureHeader: string | null): boolean {
    if (!signatureHeader) return false;
    return safeHmacCompare(rawBody, TEST_WEBHOOK_SECRET, signatureHeader);
  }

  async createRefund(): Promise<CreateRefundResult> {
    return {
      providerRefundId: `rfnd_test_${randomBytes(6).toString('hex')}`,
      status: 'PROCESSED',
    };
  }

  public static signTestCheckout(orderId: string, paymentId: string): string {
    return createHmac('sha256', TEST_CHECKOUT_SECRET)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');
  }

  public static signTestWebhook(rawBody: string): string {
    return createHmac('sha256', TEST_WEBHOOK_SECRET).update(rawBody).digest('hex');
  }
}

export function assertRazorpayKeyMatchesMode(keyId: string, mode: 'test' | 'live'): void {
  const keyMode = keyId.startsWith('rzp_live_')
    ? 'live'
    : keyId.startsWith('rzp_test_')
      ? 'test'
      : null;
  if (!keyMode) throw new Error('RAZORPAY_KEY_ID must start with rzp_test_ or rzp_live_');
  if (keyMode !== mode) {
    throw new Error(`RAZORPAY_KEY_ID is a ${keyMode}-mode key but RAZORPAY_MODE=${mode}`);
  }
}

/**
 * Real Razorpay REST API provider (Test or Live mode via RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET).
 */
export class RazorpayProvider implements PaymentProvider {
  public readonly name = 'razorpay' as const;

  /**
   * @param mode when given (the app always passes RAZORPAY_MODE) the key id prefix must match it:
   *   rzp_live_ for live, rzp_test_ for test. A mismatch throws, so a test key can never run in live mode
   *   (and a live key never in test mode).
   */
  constructor(
    private readonly keyId: string,
    private readonly keySecret: string,
    private readonly webhookSecret: string,
    mode?: 'test' | 'live'
  ) {
    if (mode) assertRazorpayKeyMatchesMode(keyId, mode);
  }

  private authHeader(): string {
    return `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64')}`;
  }

  async createOrder(params: {
    amountPaise: number;
    currency: 'INR';
    receipt: string;
  }): Promise<CreateOrderResult> {
    const res = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: this.authHeader(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: params.amountPaise,
        currency: params.currency,
        receipt: params.receipt,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      throw new AppError('INTERNAL_ERROR', 'Payment provider order creation failed', 502);
    }

    const data = (await res.json()) as { id: string; amount: number; currency: string };
    return {
      providerOrderId: data.id,
      amountPaise: data.amount,
      currency: data.currency,
    };
  }

  verifyCheckoutSignature(params: {
    providerOrderId: string;
    providerPaymentId: string;
    providerSignature: string;
  }): boolean {
    return safeHmacCompare(
      `${params.providerOrderId}|${params.providerPaymentId}`,
      this.keySecret,
      params.providerSignature
    );
  }

  verifyWebhookSignature(rawBody: string, signatureHeader: string | null): boolean {
    if (!signatureHeader || !this.webhookSecret) return false;
    return safeHmacCompare(rawBody, this.webhookSecret, signatureHeader);
  }

  async createRefund(params: RefundParams): Promise<CreateRefundResult> {
    if (params.expectedPriorRefundedPaise !== undefined) {
      const existing = await this.findAlreadyIssuedRefund(params);
      if (existing) return existing;
    }
    const base = `https://api.razorpay.com/v1/payments/${encodeURIComponent(params.providerPaymentId)}`;
    if (!Number.isInteger(params.amountPaise) || params.amountPaise <= 0) {
      throw new PaymentProviderError('Invalid refund amount', false, null);
    }
    const notes: Record<string, string> = { ...(params.notes ?? {}) };
    if (params.reason) notes['reason'] = params.reason;
    const body: Record<string, unknown> = { amount: params.amountPaise, speed: 'normal' };
    if (params.receipt) body['receipt'] = params.receipt.slice(0, 40);
    if (Object.keys(notes).length > 0) body['notes'] = notes;

    let res: Response;
    try {
      res = await fetch(`${base}/refund`, {
        method: 'POST',
        headers: { Authorization: this.authHeader(), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      // Timeout / network failure: the refund may or may not exist, so it is retryable.
      throw new PaymentProviderError('Payment provider refund request failed', true, null);
    }

    if (!res.ok) {
      const status = typeof res.status === 'number' ? res.status : 0;
      const err = (await res.json().catch(() => null)) as {
        error?: { description?: string };
      } | null;
      if (status === 400 && /already.*refund|fully refunded/i.test(err?.error?.description ?? '')) {
        return this.resolveAlreadyRefunded(base, params);
      }
      throw new PaymentProviderError(
        'Payment provider refund failed',
        status === 0 || status >= 500 || status === 429,
        status || null
      );
    }

    const data = (await res.json()) as { id: string; status: string };
    return {
      providerRefundId: data.id,
      status: data.status === 'processed' ? 'PROCESSED' : 'PENDING',
    };
  }

  /** The provider says the payment is already refunded: find that refund so callers store a real id. */
  private async resolveAlreadyRefunded(
    base: string,
    params: RefundParams
  ): Promise<CreateRefundResult> {
    try {
      const res = await fetch(`${base}/refunds`, {
        headers: { Authorization: this.authHeader() },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        const list = (await res.json()) as {
          items?: { id: string; status: string; amount: number; receipt?: string | null }[];
        };
        const items = list.items ?? [];
        const match =
          items.find((r) => params.receipt && r.receipt === params.receipt.slice(0, 40)) ??
          items.find((r) => r.amount === params.amountPaise) ??
          items[0];
        if (match) {
          return {
            providerRefundId: match.id,
            status: match.status === 'processed' ? 'PROCESSED' : 'PENDING',
            alreadyRefunded: true,
          };
        }
      }
    } catch {
      // fall through to the synthetic id
    }
    return {
      providerRefundId: `already_refunded_${params.providerPaymentId}`,
      status: 'PENDING',
      alreadyRefunded: true,
    };
  }

  /** Returns the latest refund when the payment already shows prior + amount refunded; otherwise null. */
  private async findAlreadyIssuedRefund(params: RefundParams): Promise<CreateRefundResult | null> {
    const base = `https://api.razorpay.com/v1/payments/${encodeURIComponent(params.providerPaymentId)}`;
    const headers = { Authorization: this.authHeader() };
    const payRes = await fetch(base, { headers, signal: AbortSignal.timeout(10_000) });
    if (!payRes.ok) throw new AppError('INTERNAL_ERROR', 'Payment provider lookup failed', 502);
    const pay = (await payRes.json()) as { amount_refunded?: number };
    const needed = (params.expectedPriorRefundedPaise ?? 0) + params.amountPaise;
    if (typeof pay.amount_refunded !== 'number' || pay.amount_refunded < needed) return null;
    const listRes = await fetch(`${base}/refunds`, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (!listRes.ok) throw new AppError('INTERNAL_ERROR', 'Payment provider lookup failed', 502);
    const list = (await listRes.json()) as {
      items?: Array<{ id: string; status: string; amount: number }>;
    };
    const match = list.items?.find((r) => r.amount === params.amountPaise) ?? list.items?.[0];
    if (!match) return null;
    return {
      providerRefundId: match.id,
      status: match.status === 'processed' ? 'PROCESSED' : 'PENDING',
    };
  }
}

export const testPaymentProvider = new TestPaymentProvider();

export function getPaymentProvider(): PaymentProvider {
  const env = getEnv();
  if (env.PAYMENT_PROVIDER === 'razorpay') {
    if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
      throw new Error(
        'RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are required when PAYMENT_PROVIDER=razorpay'
      );
    }
    return new RazorpayProvider(
      env.RAZORPAY_KEY_ID,
      env.RAZORPAY_KEY_SECRET,
      env.RAZORPAY_WEBHOOK_SECRET ?? '',
      env.RAZORPAY_MODE
    );
  }
  return testPaymentProvider;
}
