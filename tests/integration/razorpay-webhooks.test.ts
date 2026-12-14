import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordRefundAdjustmentInTx } from '@/modules/driver/infrastructure/driver-earnings-repository';
import { registerCustomer, registerDriver } from '@/modules/identity';
import { processPaymentWebhook, TestPaymentProvider } from '@/modules/payment';
import { prisma } from '@/shared/database/prisma';
import { UnauthorizedError, ValidationError } from '@/shared/errors';

/**
 * Razorpay webhook handling end to end on a real database, with payloads signed using the webhook secret.
 * The test environment uses the built-in test payment provider, whose HMAC-SHA256 scheme is identical to
 * Razorpay's (the provider-specific secret is the only difference; see tests/unit/razorpay-hardening.test.ts).
 * Mobiles: +919902060001 .. +919902060020 (this file uses 01 and 02).
 */
const MOBILES = ['+919902060001', '+919902060002'];
const EVT = 'evt_wh_';

let seq = 0;
const evtId = () => `${EVT}${Date.now()}_${(seq += 1)}`;

function signed(event: string, payload: Record<string, unknown>, id = evtId()) {
  const raw = JSON.stringify({ id, event, payload });
  return { raw, sig: TestPaymentProvider.signTestWebhook(raw), id };
}
const paymentEntity = (e: Record<string, unknown>) => ({ payment: { entity: e } });
const refundEntity = (refund: Record<string, unknown>, paymentId?: string) => ({
  refund: { entity: refund },
  ...(paymentId ? { payment: { entity: { id: paymentId } } } : {}),
});
const send = (s: { raw: string; sig: string }) =>
  processPaymentWebhook(s.raw, s.sig, null, 'corr-wh');

async function cleanup() {
  await prisma.driverEarningLedgerEntry.deleteMany({
    where: { payment: { customer: { normalizedMobile: { in: MOBILES } } } },
  });
  await prisma.payment.deleteMany({ where: { customer: { normalizedMobile: { in: MOBILES } } } });
  await prisma.bookingPrepayment.deleteMany({
    where: { booking: { customer: { normalizedMobile: { in: MOBILES } } } },
  });
  await prisma.booking.deleteMany({
    where: {
      OR: [
        { customer: { normalizedMobile: { in: MOBILES } } },
        { driverProfile: { user: { normalizedMobile: { in: MOBILES } } } },
      ],
    },
  });
  await prisma.paymentWebhookEvent.deleteMany({ where: { eventId: { startsWith: EVT } } });
  await prisma.user.deleteMany({ where: { normalizedMobile: { in: MOBILES } } });
}

beforeEach(cleanup);
afterAll(cleanup);

async function setupUsers() {
  const cust = await registerCustomer({
    fullName: 'Webhook Customer',
    mobileNumber: MOBILES[0]!,
    password: 'Password123',
    preferredLocale: 'en',
  });
  const drv = await registerDriver({
    fullName: 'Webhook Driver',
    mobileNumber: MOBILES[1]!,
    password: 'Password123',
    preferredLocale: 'en',
    primaryCity: 'Jabalpur',
  });
  const profile = await prisma.driverProfile.update({
    where: { userId: drv.user.id },
    data: { isPublicVisible: true, isOperationallyEligible: true },
  });
  return { cust, drv, profile };
}

const SNAPSHOT = {
  baseHourlyPaise: 30000,
  durationHours: 2,
  baseAmountPaise: 60000,
  isDemoPricing: true,
  settingKey: 'pricing.demo.city_hourly_base_paise',
};

async function makeBooking(
  customerUserId: string,
  driverProfileId: string,
  ref: string,
  status: 'REQUESTED' | 'ACCEPTED' | 'CANCELLED' = 'REQUESTED'
) {
  const start = new Date(Date.now() + 6 * 60 * 60 * 1000);
  return prisma.booking.create({
    data: {
      bookingRef: ref,
      customerUserId,
      driverProfileId,
      bookingType: 'HOURLY',
      status,
      pickupAddressText: '1 Test Road',
      pickupCity: 'Jabalpur',
      scheduledStartAt: start,
      scheduledEndAt: new Date(start.getTime() + 2 * 60 * 60 * 1000),
      durationHours: 2,
      preferredPaymentMethod: 'ONLINE',
      prepayRequired: true,
    },
  });
}

/** A post-trip online Payment awaiting capture. */
async function makeTripPayment(
  u: Awaited<ReturnType<typeof setupUsers>>,
  opts: { status?: 'PENDING' | 'CAPTURED' | 'PARTIALLY_REFUNDED'; amount?: number } = {}
) {
  const booking = await makeBooking(
    u.cust.user.id,
    u.profile.id,
    `BK-WH-${Date.now()}`,
    'ACCEPTED'
  );
  const trip = await prisma.trip.create({
    data: { bookingId: booking.id, status: 'TRIP_COMPLETED', completedAt: new Date() },
  });
  return prisma.payment.create({
    data: {
      paymentRef: `PAY-WH-${Date.now()}`,
      tripId: trip.id,
      bookingId: booking.id,
      customerUserId: u.cust.user.id,
      amountPaise: opts.amount ?? 119600,
      status: opts.status ?? 'PENDING',
      provider: 'test',
      providerOrderId: `order_wh_${Date.now()}`,
      providerPaymentId: opts.status && opts.status !== 'PENDING' ? `pay_wh_${Date.now()}` : null,
      capturedAt: opts.status && opts.status !== 'PENDING' ? new Date() : null,
      pricingSnapshotJson: SNAPSHOT,
    },
  });
}

async function makePrepayment(
  u: Awaited<ReturnType<typeof setupUsers>>,
  opts: {
    bookingStatus?: 'REQUESTED' | 'CANCELLED';
    status: 'CREATED' | 'CAPTURED' | 'REFUND_PENDING' | 'REFUNDED' | 'EXPIRED';
    paymentId?: string | null;
  }
) {
  const booking = await makeBooking(
    u.cust.user.id,
    u.profile.id,
    `BK-WHP-${Date.now()}`,
    opts.bookingStatus ?? 'REQUESTED'
  );
  const prepay = await prisma.bookingPrepayment.create({
    data: {
      bookingId: booking.id,
      customerUserId: u.cust.user.id,
      amountPaise: 60000,
      provider: 'razorpay',
      providerOrderId: `order_whp_${Date.now()}`,
      providerPaymentId: opts.paymentId === undefined ? null : opts.paymentId,
      status: opts.status,
      capturedAt: opts.status === 'CREATED' || opts.status === 'EXPIRED' ? null : new Date(),
      pricingSnapshotJson: SNAPSHOT,
    },
  });
  return { booking, prepay };
}

describe('Razorpay webhooks (PostgreSQL, signed payloads)', () => {
  it('rejects a bad signature (401) and invalid JSON with a good signature (400)', async () => {
    const s = signed('payment.captured', paymentEntity({ id: 'pay_x', order_id: 'order_x' }));
    await expect(processPaymentWebhook(s.raw, 'deadbeef', null, 'c')).rejects.toThrow(
      UnauthorizedError
    );
    await expect(processPaymentWebhook(s.raw, null, null, 'c')).rejects.toThrow(UnauthorizedError);
    // a signature over a different body does not verify the tampered body
    await expect(processPaymentWebhook(`${s.raw} `, s.sig, null, 'c')).rejects.toThrow(
      UnauthorizedError
    );
    const bad = '{not json';
    await expect(
      processPaymentWebhook(bad, TestPaymentProvider.signTestWebhook(bad), 'evt_wh_bad', 'c')
    ).rejects.toThrow(ValidationError);
    expect(
      await prisma.paymentWebhookEvent.count({ where: { eventId: { startsWith: EVT } } })
    ).toBe(0);
  });

  it('payment.captured captures the payment once; duplicate and replayed events are no-ops', async () => {
    const u = await setupUsers();
    const pay = await makeTripPayment(u);
    const s = signed(
      'payment.captured',
      paymentEntity({
        id: 'pay_wh_cap1',
        order_id: pay.providerOrderId,
        amount: pay.amountPaise,
        currency: 'INR',
      })
    );
    expect(await send(s)).toEqual({ processed: true, duplicate: false });
    const after = await prisma.payment.findUniqueOrThrow({ where: { id: pay.id } });
    expect(after.status).toBe('CAPTURED');
    expect(after.providerPaymentId).toBe('pay_wh_cap1');
    expect(after.capturedAt).not.toBeNull();
    const ledger = () =>
      prisma.driverEarningLedgerEntry.count({ where: { paymentId: pay.id, entryType: 'EARNING' } });
    expect(await ledger()).toBe(1);

    // exact duplicate delivery
    expect(await send(s)).toEqual({ processed: true, duplicate: true });
    // same business event under a NEW event id (Razorpay re-sends occasionally): still a no-op
    const again = signed(
      'payment.captured',
      paymentEntity({
        id: 'pay_wh_cap1',
        order_id: pay.providerOrderId,
        amount: pay.amountPaise,
        currency: 'INR',
      })
    );
    expect(await send(again)).toEqual({ processed: true, duplicate: false });
    expect(await ledger()).toBe(1);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: pay.id } })).status).toBe(
      'CAPTURED'
    );
  });

  it('uses the x-razorpay-event-id header as the dedupe key when present', async () => {
    const u = await setupUsers();
    const pay = await makeTripPayment(u);
    const raw = JSON.stringify({
      event: 'payment.captured',
      payload: paymentEntity({
        id: 'pay_wh_h',
        order_id: pay.providerOrderId,
        amount: pay.amountPaise,
        currency: 'INR',
      }),
    });
    const sig = TestPaymentProvider.signTestWebhook(raw);
    const id = evtId();
    expect(await processPaymentWebhook(raw, sig, id, 'c')).toEqual({
      processed: true,
      duplicate: false,
    });
    expect(await processPaymentWebhook(raw, sig, id, 'c')).toEqual({
      processed: true,
      duplicate: true,
    });
  });

  it('an amount mismatch changes no state and logs an alert-able error', async () => {
    const u = await setupUsers();
    const pay = await makeTripPayment(u);
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      for (const entity of [
        { amount: pay.amountPaise - 1, currency: 'INR' },
        { amount: pay.amountPaise, currency: 'USD' },
        { currency: 'INR' },
      ]) {
        await send(
          signed(
            'payment.captured',
            paymentEntity({ id: 'pay_wh_bad', order_id: pay.providerOrderId, ...entity })
          )
        );
      }
      expect(
        errSpy.mock.calls.some((c) => String(c[0]).includes('razorpay_webhook_amount_mismatch'))
      ).toBe(true);
    } finally {
      errSpy.mockRestore();
    }
    const after = await prisma.payment.findUniqueOrThrow({ where: { id: pay.id } });
    expect(after.status).toBe('PENDING');
    expect(after.providerPaymentId).toBeNull();
    expect(await prisma.driverEarningLedgerEntry.count({ where: { paymentId: pay.id } })).toBe(0);
  });

  it('payment.failed marks a pending payment FAILED; a later capture of the same order still wins', async () => {
    const u = await setupUsers();
    const pay = await makeTripPayment(u);
    await send(
      signed(
        'payment.failed',
        paymentEntity({
          id: 'pay_wh_f',
          order_id: pay.providerOrderId,
          error_description: 'Card declined',
        })
      )
    );
    let row = await prisma.payment.findUniqueOrThrow({ where: { id: pay.id } });
    expect(row.status).toBe('FAILED');
    expect(row.failureReason).toBe('Card declined');

    await send(
      signed(
        'payment.captured',
        paymentEntity({
          id: 'pay_wh_f2',
          order_id: pay.providerOrderId,
          amount: pay.amountPaise,
          currency: 'INR',
        })
      )
    );
    row = await prisma.payment.findUniqueOrThrow({ where: { id: pay.id } });
    expect(row.status).toBe('CAPTURED');
    expect(row.failureReason).toBeNull();

    // a stale payment.failed arriving after capture must not undo it
    await send(
      signed('payment.failed', paymentEntity({ id: 'pay_wh_f3', order_id: pay.providerOrderId }))
    );
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: pay.id } })).status).toBe(
      'CAPTURED'
    );
  });

  it('unknown events and unknown orders return 200 (processed) and change nothing', async () => {
    expect(
      await send(signed('order.paid', paymentEntity({ id: 'pay_zz', order_id: 'order_zz' })))
    ).toEqual({
      processed: true,
      duplicate: false,
    });
    expect(
      await send(
        signed(
          'payment.captured',
          paymentEntity({ id: 'pay_zz', order_id: 'order_unknown', amount: 5 })
        )
      )
    ).toEqual({ processed: true, duplicate: false });
    expect(await send(signed('payment.captured', {}))).toEqual({
      processed: true,
      duplicate: false,
    });
  });

  describe('refund events for a post-trip payment', () => {
    async function withRefund(status: 'PENDING' | 'PROCESSED' = 'PENDING') {
      const u = await setupUsers();
      const pay = await makeTripPayment(u, { status: 'PARTIALLY_REFUNDED' });
      await prisma.payment.update({ where: { id: pay.id }, data: { refundedPaise: 30000 } });
      const refund = await prisma.refund.create({
        data: {
          paymentId: pay.id,
          amountPaise: 30000,
          status,
          providerRefundId: `rfnd_wh_${Date.now()}`,
          idempotencyKey: `idem-wh-${Date.now()}`,
          processedAt: status === 'PROCESSED' ? new Date() : null,
        },
      });
      return { u, pay, refund };
    }

    it('refund.processed moves PENDING to PROCESSED once; duplicates and refund.created are no-ops', async () => {
      const { pay, refund } = await withRefund();
      const ent = {
        id: refund.providerRefundId,
        payment_id: pay.providerPaymentId,
        amount: 30000,
        currency: 'INR',
      };
      await send(signed('refund.created', refundEntity(ent)));
      expect((await prisma.refund.findUniqueOrThrow({ where: { id: refund.id } })).status).toBe(
        'PENDING'
      );

      const s = signed('refund.processed', refundEntity(ent));
      expect(await send(s)).toEqual({ processed: true, duplicate: false });
      const row = await prisma.refund.findUniqueOrThrow({ where: { id: refund.id } });
      expect(row.status).toBe('PROCESSED');
      expect(row.processedAt).not.toBeNull();
      expect(await send(s)).toEqual({ processed: true, duplicate: true });
      const payment = await prisma.payment.findUniqueOrThrow({ where: { id: pay.id } });
      expect(payment.refundedPaise).toBe(30000);
      expect(payment.status).toBe('PARTIALLY_REFUNDED');
    });

    it('refund amount mismatch changes nothing', async () => {
      const { pay, refund } = await withRefund();
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        await send(
          signed(
            'refund.processed',
            refundEntity({
              id: refund.providerRefundId,
              payment_id: pay.providerPaymentId,
              amount: 29999,
            })
          )
        );
      } finally {
        vi.restoreAllMocks();
      }
      expect((await prisma.refund.findUniqueOrThrow({ where: { id: refund.id } })).status).toBe(
        'PENDING'
      );
    });

    it('refund.failed marks the refund FAILED, gives the amount back to the payment and removes the unpaid driver adjustment', async () => {
      const { pay, refund } = await withRefund();
      // earning + adjustment as initiateRefund would have written them
      await prisma.$transaction(async (tx) => {
        const profile = await tx.driverProfile.findFirstOrThrow({
          where: { bookings: { some: { id: pay.bookingId } } },
        });
        await tx.driverEarningLedgerEntry.create({
          data: {
            driverProfileId: profile.id,
            tripId: pay.tripId,
            paymentId: pay.id,
            entryType: 'EARNING',
            grossAmountPaise: pay.amountPaise,
            commissionBpsSnapshot: 1000,
            commissionPaise: 11960,
            driverNetPaise: 107640,
          },
        });
        await recordRefundAdjustmentInTx(tx, {
          refundId: refund.id,
          paymentId: pay.id,
          tripId: pay.tripId,
          bookingId: pay.bookingId,
          refundAmountPaise: 30000,
        });
      });
      expect(await prisma.driverEarningLedgerEntry.count({ where: { refundId: refund.id } })).toBe(
        1
      );

      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        const s = signed(
          'refund.failed',
          refundEntity({
            id: refund.providerRefundId,
            payment_id: pay.providerPaymentId,
            amount: 30000,
          })
        );
        await send(s);
        expect(await send(s)).toEqual({ processed: true, duplicate: true });
      } finally {
        vi.restoreAllMocks();
      }
      expect((await prisma.refund.findUniqueOrThrow({ where: { id: refund.id } })).status).toBe(
        'FAILED'
      );
      const payment = await prisma.payment.findUniqueOrThrow({ where: { id: pay.id } });
      expect(payment.refundedPaise).toBe(0);
      expect(payment.status).toBe('CAPTURED');
      expect(await prisma.driverEarningLedgerEntry.count({ where: { refundId: refund.id } })).toBe(
        0
      );
      expect(
        await prisma.paymentAuditEvent.count({
          where: { paymentId: pay.id, eventType: 'REFUND_FAILED' },
        })
      ).toBe(1);
    });

    it('out-of-order: a young refund.processed for a known payment but unknown refund returns 503 and is retried successfully once our row exists', async () => {
      const u = await setupUsers();
      const pay = await makeTripPayment(u, { status: 'CAPTURED' });
      const refundId = `rfnd_wh_late_${Date.now()}`;
      const s = signed(
        'refund.processed',
        refundEntity(
          {
            id: refundId,
            payment_id: pay.providerPaymentId,
            amount: 10000,
            created_at: Math.floor(Date.now() / 1000),
          },
          pay.providerPaymentId!
        )
      );
      await expect(send(s)).rejects.toMatchObject({ statusCode: 503 });
      // the dedupe row was rolled back, so Razorpay's retry will be processed normally
      expect(await prisma.paymentWebhookEvent.count({ where: { eventId: s.id } })).toBe(0);

      // our own refund row is committed afterwards
      await prisma.payment.update({
        where: { id: pay.id },
        data: { refundedPaise: 10000, status: 'PARTIALLY_REFUNDED' },
      });
      await prisma.refund.create({
        data: {
          paymentId: pay.id,
          amountPaise: 10000,
          status: 'PENDING',
          providerRefundId: refundId,
          idempotencyKey: `idem-late-${Date.now()}`,
        },
      });
      expect(await send(s)).toEqual({ processed: true, duplicate: false });
      expect(
        (await prisma.refund.findUniqueOrThrow({ where: { providerRefundId: refundId } })).status
      ).toBe('PROCESSED');
    });

    it('a refund made outside the app (old, unmatched) is logged and acknowledged with 200', async () => {
      const u = await setupUsers();
      const pay = await makeTripPayment(u, { status: 'CAPTURED' });
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        const res = await send(
          signed(
            'refund.processed',
            refundEntity({
              id: 'rfnd_dashboard_1',
              payment_id: pay.providerPaymentId,
              amount: 5000,
              created_at: Math.floor(Date.now() / 1000) - 7200,
            })
          )
        );
        expect(res).toEqual({ processed: true, duplicate: false });
        expect(
          errSpy.mock.calls.some((c) => String(c[0]).includes('razorpay_webhook_refund_unmatched'))
        ).toBe(true);
      } finally {
        errSpy.mockRestore();
      }
      expect((await prisma.payment.findUniqueOrThrow({ where: { id: pay.id } })).status).toBe(
        'CAPTURED'
      );
    });
  });

  describe('booking prepayments', () => {
    it('payment.captured captures a CREATED prepayment on an open booking', async () => {
      const u = await setupUsers();
      const { prepay } = await makePrepayment(u, { status: 'CREATED' });
      await send(
        signed(
          'payment.captured',
          paymentEntity({
            id: 'pay_whp_1',
            order_id: prepay.providerOrderId,
            amount: 60000,
            currency: 'INR',
          })
        )
      );
      const row = await prisma.bookingPrepayment.findUniqueOrThrow({ where: { id: prepay.id } });
      expect(row.status).toBe('CAPTURED');
      expect(row.providerPaymentId).toBe('pay_whp_1');
    });

    it('an amount mismatch leaves the prepayment untouched', async () => {
      const u = await setupUsers();
      const { prepay } = await makePrepayment(u, { status: 'CREATED' });
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        await send(
          signed(
            'payment.captured',
            paymentEntity({
              id: 'pay_whp_2',
              order_id: prepay.providerOrderId,
              amount: 100,
              currency: 'INR',
            })
          )
        );
      } finally {
        vi.restoreAllMocks();
      }
      expect(
        (await prisma.bookingPrepayment.findUniqueOrThrow({ where: { id: prepay.id } })).status
      ).toBe('CREATED');
    });

    it('a capture for an already CANCELLED booking is refunded automatically', async () => {
      const u = await setupUsers();
      const { prepay } = await makePrepayment(u, { status: 'CREATED', bookingStatus: 'CANCELLED' });
      await send(
        signed(
          'payment.captured',
          paymentEntity({
            id: 'pay_whp_3',
            order_id: prepay.providerOrderId,
            amount: 60000,
            currency: 'INR',
          })
        )
      );
      const row = await prisma.bookingPrepayment.findUniqueOrThrow({ where: { id: prepay.id } });
      expect(row.status).toBe('REFUNDED');
      expect(row.providerRefundId).toBeTruthy();
    });

    it('a capture that arrives after the unpaid booking EXPIRED is refunded automatically', async () => {
      const u = await setupUsers();
      const { prepay } = await makePrepayment(u, { status: 'EXPIRED', bookingStatus: 'CANCELLED' });
      await send(
        signed(
          'payment.captured',
          paymentEntity({
            id: 'pay_whp_4',
            order_id: prepay.providerOrderId,
            amount: 60000,
            currency: 'INR',
          })
        )
      );
      const row = await prisma.bookingPrepayment.findUniqueOrThrow({ where: { id: prepay.id } });
      expect(row.status).toBe('REFUNDED');
      expect(row.providerPaymentId).toBe('pay_whp_4');
    });

    it('refund.processed finalises a REFUND_PENDING prepayment; refund.failed puts it back for retry', async () => {
      const u = await setupUsers();
      const { prepay } = await makePrepayment(u, {
        status: 'REFUND_PENDING',
        paymentId: 'pay_whp_5',
      });
      const ent = { id: 'rfnd_whp_5', payment_id: 'pay_whp_5', amount: 60000, currency: 'INR' };
      await send(signed('refund.processed', refundEntity(ent)));
      let row = await prisma.bookingPrepayment.findUniqueOrThrow({ where: { id: prepay.id } });
      expect(row.status).toBe('REFUNDED');
      expect(row.providerRefundId).toBe('rfnd_whp_5');
      expect(row.refundedAt).not.toBeNull();

      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        await send(signed('refund.failed', refundEntity(ent)));
      } finally {
        vi.restoreAllMocks();
      }
      row = await prisma.bookingPrepayment.findUniqueOrThrow({ where: { id: prepay.id } });
      expect(row.status).toBe('REFUND_PENDING');
      expect(row.providerRefundId).toBeNull();
      expect(row.refundedAt).toBeNull();
    });

    it('prepayment refund amount must equal amount minus retained fee', async () => {
      const u = await setupUsers();
      const { prepay } = await makePrepayment(u, {
        status: 'REFUND_PENDING',
        paymentId: 'pay_whp_6',
      });
      await prisma.bookingPrepayment.update({
        where: { id: prepay.id },
        data: { retainedFeePaise: 12000 },
      });
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        // full-amount refund event while a 12000 fee was retained: mismatch, no change
        await send(
          signed(
            'refund.processed',
            refundEntity({ id: 'rfnd_whp_6', payment_id: 'pay_whp_6', amount: 60000 })
          )
        );
        expect(
          (await prisma.bookingPrepayment.findUniqueOrThrow({ where: { id: prepay.id } })).status
        ).toBe('REFUND_PENDING');
        await send(
          signed(
            'refund.processed',
            refundEntity({ id: 'rfnd_whp_6', payment_id: 'pay_whp_6', amount: 48000 })
          )
        );
      } finally {
        vi.restoreAllMocks();
      }
      expect(
        (await prisma.bookingPrepayment.findUniqueOrThrow({ where: { id: prepay.id } })).status
      ).toBe('REFUNDED');
    });
  });
});
