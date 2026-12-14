import { describe, expect, it } from 'vitest';
import {
  assertValidPaymentTransition,
  calculateTripPaymentAmountPaise,
  validateRefundAmount,
} from '@/modules/payment/domain/payment-rules';
import { TestPaymentProvider } from '@/modules/payment/infrastructure/providers/payment-provider';
import {
  createPaymentSchema,
  refundPaymentSchema,
} from '@/modules/payment/validation/payment-schema';
import { ConflictError, ValidationError } from '@/shared/errors';

describe('payment domain & Razorpay signature unit rules', () => {
  it('calculates integer paise amounts and rejects non-integer inputs', () => {
    expect(calculateTripPaymentAmountPaise({ baseHourlyPaise: 29900, durationHours: 4 })).toBe(
      119600
    );
    expect(() =>
      calculateTripPaymentAmountPaise({ baseHourlyPaise: 299.5, durationHours: 4 })
    ).toThrow(ValidationError);
  });

  it('enforces payment state transitions and refund bounds', () => {
    expect(() => assertValidPaymentTransition('PENDING', 'CAPTURED')).not.toThrow();
    expect(() => assertValidPaymentTransition('REFUNDED', 'CAPTURED')).toThrow(ConflictError);

    expect(() =>
      validateRefundAmount({
        capturedPaise: 10000,
        alreadyRefundedPaise: 4000,
        requestedPaise: 6000,
      })
    ).not.toThrow();

    expect(() =>
      validateRefundAmount({
        capturedPaise: 10000,
        alreadyRefundedPaise: 4000,
        requestedPaise: 6001,
      })
    ).toThrow(ConflictError);
  });

  it('rejects browser-supplied amountPaise or status in createPaymentSchema', () => {
    expect(
      createPaymentSchema.safeParse({
        tripId: 'trip_1',
        idempotencyKey: 'idem-pay-123456',
        amountPaise: 100, // mass-assignment attempt
      }).success
    ).toBe(false);

    expect(
      refundPaymentSchema.safeParse({
        amountPaise: 5000,
        idempotencyKey: 'idem-ref-123456',
      }).success
    ).toBe(true);
  });

  it('verifies checkout and webhook HMAC-SHA256 signatures', () => {
    const provider = new TestPaymentProvider();
    const sig = TestPaymentProvider.signTestCheckout('order_1', 'pay_1');
    expect(
      provider.verifyCheckoutSignature({
        providerOrderId: 'order_1',
        providerPaymentId: 'pay_1',
        providerSignature: sig,
      })
    ).toBe(true);
    expect(
      provider.verifyCheckoutSignature({
        providerOrderId: 'order_1',
        providerPaymentId: 'pay_1',
        providerSignature: 'deadbeef',
      })
    ).toBe(false);

    const rawBody = '{"id":"evt_1","event":"payment.captured"}';
    const whSig = TestPaymentProvider.signTestWebhook(rawBody);
    expect(provider.verifyWebhookSignature(rawBody, whSig)).toBe(true);
    expect(provider.verifyWebhookSignature(rawBody, 'tampered')).toBe(false);
  });
});
