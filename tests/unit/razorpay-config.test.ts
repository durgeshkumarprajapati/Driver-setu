import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RazorpayProvider } from '@/modules/payment/infrastructure/providers/payment-provider';
import { getEnv } from '@/shared/env';
import { AppError } from '@/shared/errors';

const BASE = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  SESSION_SECRET: 'unit-test-session-secret-0123456789abcdef',
};
const TEST_KEYS = {
  RAZORPAY_KEY_ID: 'rzp_test_AbCdEf123456',
  RAZORPAY_KEY_SECRET: 'test_secret_value',
};
const LIVE_KEYS = {
  RAZORPAY_KEY_ID: 'rzp_live_AbCdEf123456',
  RAZORPAY_KEY_SECRET: 'live_secret_value',
};

describe('payment provider selection from environment', () => {
  it('uses the built-in test provider when no Razorpay credentials exist', () => {
    expect(getEnv({ ...BASE }).PAYMENT_PROVIDER).toBe('test');
  });

  it('automatically uses Razorpay when both credentials are set (PAYMENT_PROVIDER unset)', () => {
    expect(getEnv({ ...BASE, ...TEST_KEYS }).PAYMENT_PROVIDER).toBe('razorpay');
  });

  it('does not switch on with only one credential', () => {
    expect(getEnv({ ...BASE, RAZORPAY_KEY_ID: TEST_KEYS.RAZORPAY_KEY_ID }).PAYMENT_PROVIDER).toBe(
      'test'
    );
  });

  it('respects an explicit choice even when credentials exist', () => {
    expect(getEnv({ ...BASE, ...TEST_KEYS, PAYMENT_PROVIDER: 'test' }).PAYMENT_PROVIDER).toBe(
      'test'
    );
  });

  it('requires credentials when Razorpay is forced', () => {
    expect(() => getEnv({ ...BASE, PAYMENT_PROVIDER: 'razorpay' })).toThrow(
      /RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are required/
    );
  });

  it('rejects keys that do not look like Razorpay keys', () => {
    expect(() => getEnv({ ...BASE, RAZORPAY_KEY_ID: 'abc123', RAZORPAY_KEY_SECRET: 's' })).toThrow(
      /must start with rzp_test_ or rzp_live_/
    );
  });

  it('refuses a key whose mode disagrees with RAZORPAY_MODE (no accidental live charges)', () => {
    expect(() => getEnv({ ...BASE, ...LIVE_KEYS })).toThrow(/live-mode key but RAZORPAY_MODE=test/);
    expect(() =>
      getEnv({ ...BASE, ...TEST_KEYS, RAZORPAY_MODE: 'live', APP_ENVIRONMENT: 'production' })
    ).toThrow(/test-mode key but RAZORPAY_MODE=live/);
  });

  it('only allows live mode in an explicit production environment', () => {
    expect(() => getEnv({ ...BASE, ...LIVE_KEYS, RAZORPAY_MODE: 'live' })).toThrow(
      /APP_ENVIRONMENT=production/
    );
    const ok = getEnv({
      ...BASE,
      ...LIVE_KEYS,
      RAZORPAY_MODE: 'live',
      APP_ENVIRONMENT: 'production',
      NODE_ENV: 'test',
    });
    expect(ok.PAYMENT_PROVIDER).toBe('razorpay');
  });
});

describe('Razorpay REST client', () => {
  const provider = new RazorpayProvider('rzp_test_KEY', 'sekret', 'whsec');
  afterEach(() => vi.unstubAllGlobals());

  it('creates an order in integer paise with basic auth and returns the order id', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'order_Abc123', amount: 119600, currency: 'INR' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const order = await provider.createOrder({
      amountPaise: 119600,
      currency: 'INR',
      receipt: 'PAY-1',
    });
    expect(order).toEqual({
      providerOrderId: 'order_Abc123',
      amountPaise: 119600,
      currency: 'INR',
    });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.razorpay.com/v1/orders');
    expect((init as RequestInit).method).toBe('POST');
    expect(((init as RequestInit).headers as Record<string, string>)['Authorization']).toBe(
      `Basic ${Buffer.from('rzp_test_KEY:sekret').toString('base64')}`
    );
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({
      amount: 119600,
      currency: 'INR',
      receipt: 'PAY-1',
    });
  });

  it('maps a gateway failure to a 502 without leaking provider details', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ error: { description: 'Authentication failed' } }),
      })
    );
    const err = await provider
      .createOrder({ amountPaise: 100, currency: 'INR', receipt: 'x' })
      .catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).statusCode).toBe(502);
    expect(String((err as AppError).message)).not.toMatch(/sekret|Authentication/);
  });

  it('verifies the real Razorpay checkout signature scheme (HMAC-SHA256 of "order|payment" with the key secret)', () => {
    const sig = createHmac('sha256', 'sekret').update('order_Abc123|pay_Xyz789').digest('hex');
    const ok = {
      providerOrderId: 'order_Abc123',
      providerPaymentId: 'pay_Xyz789',
      providerSignature: sig,
    };
    expect(provider.verifyCheckoutSignature(ok)).toBe(true);
    expect(provider.verifyCheckoutSignature({ ...ok, providerPaymentId: 'pay_Other' })).toBe(false);
    expect(provider.verifyCheckoutSignature({ ...ok, providerOrderId: 'order_Other' })).toBe(false);
    expect(provider.verifyCheckoutSignature({ ...ok, providerSignature: 'deadbeef' })).toBe(false);
    expect(provider.verifyCheckoutSignature({ ...ok, providerSignature: '' })).toBe(false);
    // signed with a different secret (e.g. the test provider's) must not verify
    const other = createHmac('sha256', 'another').update('order_Abc123|pay_Xyz789').digest('hex');
    expect(provider.verifyCheckoutSignature({ ...ok, providerSignature: other })).toBe(false);
  });

  it('verifies webhook signatures with the webhook secret and rejects when none is configured', () => {
    const body = JSON.stringify({ event: 'payment.captured' });
    const sig = createHmac('sha256', 'whsec').update(body).digest('hex');
    expect(provider.verifyWebhookSignature(body, sig)).toBe(true);
    expect(provider.verifyWebhookSignature(body + ' ', sig)).toBe(false);
    expect(provider.verifyWebhookSignature(body, null)).toBe(false);
    expect(new RazorpayProvider('k', 's', '').verifyWebhookSignature(body, sig)).toBe(false);
  });

  it('refunds by payment id in paise', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ id: 'rfnd_1', status: 'processed' }) });
    vi.stubGlobal('fetch', fetchMock);
    const r = await provider.createRefund({
      providerPaymentId: 'pay_Xyz789',
      amountPaise: 5000,
      reason: 'test',
    });
    expect(r).toEqual({ providerRefundId: 'rfnd_1', status: 'PROCESSED' });
    expect(fetchMock.mock.calls[0]![0]).toBe(
      'https://api.razorpay.com/v1/payments/pay_Xyz789/refund'
    );
  });
});
