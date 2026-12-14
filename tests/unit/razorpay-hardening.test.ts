import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  amountMatches,
  isHandledEvent,
  isWithinRefundRetryWindow,
  parseWebhookBody,
} from '@/modules/payment/domain/webhook-events';
import {
  PaymentProviderError,
  RazorpayProvider,
  TestPaymentProvider,
  assertRazorpayKeyMatchesMode,
} from '@/modules/payment/infrastructure/providers/payment-provider';
import { ValidationError } from '@/shared/errors';

afterEach(() => vi.unstubAllGlobals());

const live = () => new RazorpayProvider('rzp_live_KEY', 'sekret', 'whsec', 'live');

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('Razorpay key / mode guard at provider construction', () => {
  it('refuses a test key in live mode and a live key in test mode', () => {
    expect(() => new RazorpayProvider('rzp_test_K', 's', 'w', 'live')).toThrow(
      /test-mode key but RAZORPAY_MODE=live/
    );
    expect(() => new RazorpayProvider('rzp_live_K', 's', 'w', 'test')).toThrow(
      /live-mode key but RAZORPAY_MODE=test/
    );
    expect(() => new RazorpayProvider('abc', 's', 'w', 'live')).toThrow(/rzp_test_ or rzp_live_/);
  });

  it('accepts matching keys', () => {
    expect(() => new RazorpayProvider('rzp_live_K', 's', 'w', 'live')).not.toThrow();
    expect(() => new RazorpayProvider('rzp_test_K', 's', 'w', 'test')).not.toThrow();
    expect(() => assertRazorpayKeyMatchesMode('rzp_test_K', 'test')).not.toThrow();
  });
});

describe('Razorpay refund request shape', () => {
  it('POSTs /v1/payments/{id}/refund with basic auth, paise amount, speed normal, receipt and notes', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(200, { id: 'rfnd_1', status: 'pending' }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await live().createRefund({
      providerPaymentId: 'pay_ABC',
      amountPaise: 48000,
      reason: 'Customer cancelled',
      receipt: 'refund-key-0123456789',
      notes: { bookingRef: 'BK-1' },
    });
    expect(r).toEqual({ providerRefundId: 'rfnd_1', status: 'PENDING' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.razorpay.com/v1/payments/pay_ABC/refund');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers['Authorization']).toBe(
      `Basic ${Buffer.from('rzp_live_KEY:sekret').toString('base64')}`
    );
    expect(headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(init.body as string)).toEqual({
      amount: 48000,
      speed: 'normal',
      receipt: 'refund-key-0123456789',
      notes: { bookingRef: 'BK-1', reason: 'Customer cancelled' },
    });
  });

  it('supports a PARTIAL refund (amount below the captured amount is sent as-is) and truncates long receipts', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(200, { id: 'rfnd_2', status: 'processed' }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await live().createRefund({
      providerPaymentId: 'pay_ABC',
      amountPaise: 80000,
      receipt: 'x'.repeat(60),
    });
    expect(r.status).toBe('PROCESSED');
    const body = JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string);
    expect(body.amount).toBe(80000);
    expect(body.receipt).toHaveLength(40);
    expect(body.notes).toBeUndefined();
  });

  it('rejects non-positive / fractional amounts before calling the API', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    for (const amountPaise of [0, -5, 10.5]) {
      await expect(
        live().createRefund({ providerPaymentId: 'pay_ABC', amountPaise })
      ).rejects.toBeInstanceOf(PaymentProviderError);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('treats 400 "already refunded" as success and returns the existing refund', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(400, { error: { description: 'The payment has been fully refunded already' } })
      )
      .mockResolvedValueOnce(
        jsonResponse(200, {
          items: [
            {
              id: 'rfnd_old',
              status: 'processed',
              amount: 48000,
              receipt: 'refund-key-0123456789',
            },
          ],
        })
      );
    vi.stubGlobal('fetch', fetchMock);
    const r = await live().createRefund({
      providerPaymentId: 'pay_ABC',
      amountPaise: 48000,
      receipt: 'refund-key-0123456789',
    });
    expect(r).toEqual({ providerRefundId: 'rfnd_old', status: 'PROCESSED', alreadyRefunded: true });
    expect(fetchMock.mock.calls[1]![0]).toBe(
      'https://api.razorpay.com/v1/payments/pay_ABC/refunds'
    );
  });

  it('falls back to a synthetic id when the refund list cannot be read', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse(400, { error: { description: 'already refunded' } }))
        .mockRejectedValueOnce(new Error('boom'))
    );
    const r = await live().createRefund({ providerPaymentId: 'pay_ABC', amountPaise: 100 });
    expect(r.alreadyRefunded).toBe(true);
    expect(r.providerRefundId).toBe('already_refunded_pay_ABC');
  });

  it('maps 5xx and 429 to retryable errors, other 4xx to non-retryable', async () => {
    for (const [status, retryable] of [
      [500, true],
      [503, true],
      [429, true],
      [400, false],
      [401, false],
    ] as const) {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(jsonResponse(status, { error: { description: 'something odd' } }))
      );
      const err = (await live()
        .createRefund({ providerPaymentId: 'pay_ABC', amountPaise: 100 })
        .catch((e) => e)) as PaymentProviderError;
      expect(err).toBeInstanceOf(PaymentProviderError);
      expect(err.retryable).toBe(retryable);
      expect(err.providerStatus).toBe(status);
      expect(err.statusCode).toBe(502);
      expect(err.message).not.toMatch(/sekret|odd/);
    }
  });

  it('maps timeouts / network errors to a retryable error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('timeout', 'TimeoutError')));
    const err = (await live()
      .createRefund({ providerPaymentId: 'pay_ABC', amountPaise: 100 })
      .catch((e) => e)) as PaymentProviderError;
    expect(err.retryable).toBe(true);
    expect(err.providerStatus).toBeNull();
  });

  it('keeps the existing full-argument call working (no receipt/notes)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(200, { id: 'rfnd_3', status: 'processed' }));
    vi.stubGlobal('fetch', fetchMock);
    await live().createRefund({ providerPaymentId: 'pay_ABC', amountPaise: 5000, reason: 'test' });
    const body = JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string);
    expect(body).toEqual({ amount: 5000, speed: 'normal', notes: { reason: 'test' } });
  });
});

describe('webhook signature (raw body, HMAC-SHA256, constant time)', () => {
  const body = JSON.stringify({ event: 'payment.captured', payload: { a: 1 } });
  const sign = (b: string, secret = 'whsec') =>
    createHmac('sha256', secret).update(b).digest('hex');

  it('accepts the exact raw body only', () => {
    const p = live();
    expect(p.verifyWebhookSignature(body, sign(body))).toBe(true);
    // re-serialised / pretty-printed JSON has a different signature: the RAW body is what counts
    expect(p.verifyWebhookSignature(JSON.stringify(JSON.parse(body), null, 2), sign(body))).toBe(
      false
    );
    expect(p.verifyWebhookSignature(`${body}\n`, sign(body))).toBe(false);
  });

  it('rejects missing, short, long, non-hex and wrong-secret signatures without throwing', () => {
    const p = live();
    expect(p.verifyWebhookSignature(body, null)).toBe(false);
    expect(p.verifyWebhookSignature(body, '')).toBe(false);
    expect(p.verifyWebhookSignature(body, 'abcd')).toBe(false);
    expect(p.verifyWebhookSignature(body, `${sign(body)}00`)).toBe(false);
    expect(p.verifyWebhookSignature(body, 'zz'.repeat(32))).toBe(false);
    expect(p.verifyWebhookSignature(body, sign(body, 'other'))).toBe(false);
  });

  it('the test provider verifies with its own secret and rejects Razorpay-secret signatures', () => {
    const t = new TestPaymentProvider();
    expect(t.verifyWebhookSignature(body, TestPaymentProvider.signTestWebhook(body))).toBe(true);
    expect(t.verifyWebhookSignature(body, sign(body))).toBe(false);
  });
});

describe('webhook payload helpers', () => {
  it('parses payment and refund entities', () => {
    const p = parseWebhookBody(
      JSON.stringify({
        id: 'evt_1',
        event: 'refund.processed',
        payload: {
          refund: { entity: { id: 'rfnd_1', payment_id: 'pay_1', amount: 100 } },
          payment: { entity: { id: 'pay_1' } },
        },
      })
    );
    expect(p).toMatchObject({
      id: 'evt_1',
      event: 'refund.processed',
      refund: { id: 'rfnd_1', amount: 100 },
      payment: { id: 'pay_1' },
    });
  });

  it('rejects invalid JSON and bodies without an event with a 400', () => {
    expect(() => parseWebhookBody('{nope')).toThrow(ValidationError);
    expect(() => parseWebhookBody('{}')).toThrow(ValidationError);
    expect(() => parseWebhookBody('null')).toThrow(ValidationError);
  });

  it('knows the handled events', () => {
    for (const e of [
      'payment.captured',
      'payment.failed',
      'refund.created',
      'refund.processed',
      'refund.failed',
    ]) {
      expect(isHandledEvent(e)).toBe(true);
    }
    expect(isHandledEvent('order.paid')).toBe(false);
  });

  it('amount matching is exact, integer, INR only', () => {
    expect(amountMatches(100, 100, 'INR')).toBe(true);
    expect(amountMatches(100, 100, undefined)).toBe(true);
    expect(amountMatches(100, 101, 'INR')).toBe(false);
    expect(amountMatches(100, undefined, 'INR')).toBe(false);
    expect(amountMatches(100, '100', 'INR')).toBe(false);
    expect(amountMatches(100, 100.5, 'INR')).toBe(false);
    expect(amountMatches(100, 100, 'USD')).toBe(false);
  });

  it('refund retry window: young or unknown-age refunds are retried, old ones are not', () => {
    const now = 1_800_000_000_000;
    expect(isWithinRefundRetryWindow(undefined, now)).toBe(true);
    expect(isWithinRefundRetryWindow(now / 1000 - 30, now)).toBe(true);
    expect(isWithinRefundRetryWindow(now / 1000 - 3600, now)).toBe(false);
  });
});
