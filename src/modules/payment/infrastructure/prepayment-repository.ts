import { Prisma } from '@/generated/prisma/client';
import { recordDriverEarningLedgerInTx } from '@/modules/driver/infrastructure/driver-earnings-repository';
import { dispatchNotification } from '@/modules/notifications';
import { generatePaymentRef } from '@/modules/payment/domain/payment-rules';
import { getPaymentProvider } from '@/modules/payment/infrastructure/providers/payment-provider';
import { prisma } from '@/shared/database/prisma';
import { getEnv } from '@/shared/env';
import { formatInrFromPaise } from '@/shared/utils/format';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '@/shared/errors';

/**
 * Full-fare prepayment at booking (policy decided by the product owner, 2026-12-07):
 *  - the customer pays the full fare online when booking (only when Razorpay is live);
 *  - full refund if the driver declines, or if the customer cancels (no cancellation window or fee);
 *  - the driver never sees, and cannot accept, a prepaid booking until the payment is CAPTURED;
 *  - unpaid prepaid bookings are cancelled after PREPAY_EXPIRY_MINUTES;
 *  - when the trip completes the prepayment becomes the trip's normal Payment (CAPTURED) and the driver's
 *    earning ledger entry is recorded then (never earlier).
 */
export const PREPAY_EXPIRY_MINUTES = 30;
const RATE_KEY = 'pricing.demo.city_hourly_base_paise';

export interface PrepayCheckoutDto {
  provider: 'razorpay' | 'test';
  keyId: string | null;
  orderId: string | null;
  amountPaise: number;
  currency: string;
  bookingRef: string;
}

function orderIsRazorpay(orderId: string | null): orderId is string {
  return Boolean(orderId) && !orderId!.startsWith('order_test_');
}

/** Hourly rate x hours in integer paise from the configured rate (same source as the post-trip payment). */
async function priceBooking(
  client: Prisma.TransactionClient | typeof prisma,
  durationHours: number
) {
  const rate = await client.systemSetting.findUnique({ where: { key: RATE_KEY } });
  const baseHourlyPaise = (rate?.valueJson as { amountPaise?: number } | null)?.amountPaise;
  if (!baseHourlyPaise || !Number.isInteger(baseHourlyPaise) || baseHourlyPaise <= 0) {
    throw new ValidationError('Configured hourly pricing rate is unavailable');
  }
  return {
    amountPaise: baseHourlyPaise * durationHours,
    snapshot: {
      baseHourlyPaise,
      durationHours,
      baseAmountPaise: baseHourlyPaise * durationHours,
      isDemoPricing: rate?.isDemoData ?? true,
      settingKey: RATE_KEY,
    },
  };
}

/** Creates (or reuses) the Razorpay order for an unpaid prepaid booking and returns Checkout parameters. */
export async function prepareBookingPrepaymentRepo(
  customerUserId: string,
  bookingId: string
): Promise<PrepayCheckoutDto> {
  const provider = getPaymentProvider();
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { prepayment: true },
  });
  if (!booking) throw new NotFoundError('Booking not found');
  if (booking.customerUserId !== customerUserId) {
    throw new ForbiddenError('You do not have access to this booking');
  }
  if (!booking.prepayRequired) throw new ConflictError('This booking does not require prepayment');
  if (booking.status !== 'REQUESTED') {
    throw new ConflictError('This booking is no longer open for payment');
  }
  if (booking.prepayment && booking.prepayment.status !== 'CREATED') {
    throw new ConflictError('This booking is already paid or closed');
  }
  if (provider.name !== 'razorpay') {
    return {
      provider: 'test',
      keyId: null,
      orderId: null,
      amountPaise: 0,
      currency: 'INR',
      bookingRef: booking.bookingRef,
    };
  }

  const priced = await priceBooking(prisma, booking.durationHours);
  let prepayment = booking.prepayment;
  if (!prepayment) {
    try {
      prepayment = await prisma.bookingPrepayment.create({
        data: {
          bookingId: booking.id,
          customerUserId,
          amountPaise: priced.amountPaise,
          provider: provider.name,
          pricingSnapshotJson: priced.snapshot,
        },
      });
    } catch (err) {
      // Two tabs opening checkout at once: the unique bookingId index makes the loser reuse the row
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
      prepayment = await prisma.bookingPrepayment.findUniqueOrThrow({
        where: { bookingId: booking.id },
      });
    }
  }

  let orderId = prepayment.providerOrderId;
  if (!orderIsRazorpay(orderId)) {
    const order = await provider.createOrder({
      amountPaise: prepayment.amountPaise,
      currency: 'INR',
      receipt: `bk_${booking.bookingRef}`.slice(0, 40),
    });
    orderId = order.providerOrderId;
    await prisma.bookingPrepayment.update({
      where: { id: prepayment.id },
      data: { providerOrderId: orderId, provider: provider.name },
    });
  }

  return {
    provider: 'razorpay',
    keyId: getEnv().RAZORPAY_KEY_ID ?? null,
    orderId,
    amountPaise: prepayment.amountPaise,
    currency: prepayment.currency,
    bookingRef: booking.bookingRef,
  };
}

/** Marks a prepayment CAPTURED (idempotent). Returns the booking state so callers can notify or refund. */
async function markCapturedInTx(
  tx: Prisma.TransactionClient,
  prepaymentId: string,
  providerPaymentId: string | null
): Promise<{ changed: boolean; bookingId: string; bookingStatus: string; driverUserId: string }> {
  const p = await tx.bookingPrepayment.findUniqueOrThrow({
    where: { id: prepaymentId },
    include: { booking: { include: { driverProfile: { select: { userId: true } } } } },
  });
  const ctx = {
    bookingId: p.bookingId,
    bookingStatus: p.booking.status as string,
    driverUserId: p.booking.driverProfile.userId,
  };
  if (p.status !== 'CREATED') return { changed: false, ...ctx };
  await tx.bookingPrepayment.update({
    where: { id: p.id },
    data: {
      status: 'CAPTURED',
      capturedAt: new Date(),
      providerPaymentId: providerPaymentId ?? p.providerPaymentId,
    },
  });
  return { changed: true, ...ctx };
}

async function afterCapture(result: {
  changed: boolean;
  bookingId: string;
  bookingStatus: string;
  driverUserId: string;
}) {
  if (!result.changed) return;
  if (result.bookingStatus === 'REQUESTED' || result.bookingStatus === 'ACCEPTED') {
    // Only now does the driver hear about the request
    const b = await prisma.booking.findUnique({
      where: { id: result.bookingId },
      select: { id: true, bookingRef: true, pickupCity: true },
    });
    if (b) {
      await dispatchNotification({
        recipientUserId: result.driverUserId,
        category: 'BOOKING',
        eventKey: 'booking.requested',
        idempotencyKey: `booking.requested:${b.id}`,
        titleKey: 'notifications.events.bookingRequestedTitle',
        bodyKey: 'notifications.events.bookingRequestedBody',
        params: { bookingRef: b.bookingRef, pickupCity: b.pickupCity },
        actionUrl: '/driver',
      });
    }
  } else {
    // Paid after the booking was already cancelled/declined/expired: give the money straight back
    await refundPrepaymentForBooking(
      result.bookingId,
      'Booking closed before payment was received'
    );
  }
}

/** Called after Razorpay Checkout succeeds in the browser; the signature is verified server-side. */
export async function verifyBookingPrepaymentRepo(
  customerUserId: string,
  bookingId: string,
  input: { providerOrderId: string; providerPaymentId: string; providerSignature: string }
): Promise<{ status: 'CAPTURED' }> {
  const provider = getPaymentProvider();
  const p = await prisma.bookingPrepayment.findUnique({ where: { bookingId } });
  if (!p) throw new NotFoundError('Prepayment not found');
  if (p.customerUserId !== customerUserId) {
    throw new ForbiddenError('You do not have access to this payment');
  }
  if (p.status === 'CAPTURED') return { status: 'CAPTURED' };
  if (p.status !== 'CREATED') throw new ConflictError('This payment is closed');
  if (p.providerOrderId !== input.providerOrderId) throw new ValidationError('Order ID mismatch');
  if (!provider.verifyCheckoutSignature(input)) {
    throw new UnauthorizedError('Invalid payment verification signature');
  }

  const result = await prisma.$transaction(
    (tx) => markCapturedInTx(tx, p.id, input.providerPaymentId),
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
  );
  await afterCapture(result);
  return { status: 'CAPTURED' };
}

/**
 * Webhook branch for orders that belong to a prepayment (the browser may have closed after paying).
 * Returns the capture result so the caller can notify/refund after its own transaction commits.
 */
export async function handlePrepaymentWebhookInTx(
  tx: Prisma.TransactionClient,
  event: string,
  orderId: string,
  providerPaymentId: string | undefined
) {
  const p = await tx.bookingPrepayment.findUnique({ where: { providerOrderId: orderId } });
  if (!p || event !== 'payment.captured') return null;
  return markCapturedInTx(tx, p.id, providerPaymentId ?? null);
}
export { afterCapture as afterPrepaymentCapture };

/**
 * Refund of a captured prepayment (full unless a cancellation / no-show fee was retained: then
 * refundAmountPaise = amountPaise - retainedFeePaise, recorded when the cancellation was decided).
 * Safe to call repeatedly: only CAPTURED / REFUND_PENDING rows are touched. If the provider call fails the
 * row stays REFUND_PENDING and is retried later with the same recorded amount. Razorpay is asked whether
 * the refund already went out before refunding again (lost-response retry guard).
 */
export async function refundPrepaymentForBooking(
  bookingId: string,
  reason: string
): Promise<'REFUNDED' | 'REFUND_PENDING' | 'NONE'> {
  const claimed = await prisma.bookingPrepayment.updateMany({
    where: { bookingId, status: 'CAPTURED' },
    data: { status: 'REFUND_PENDING', refundReason: reason },
  });
  const p = await prisma.bookingPrepayment.findUnique({ where: { bookingId } });
  if (!p || (claimed.count === 0 && p.status !== 'REFUND_PENDING')) return 'NONE';
  if (p.status !== 'REFUND_PENDING') return 'NONE';
  if (!p.providerPaymentId) return 'REFUND_PENDING';

  const refundAmountPaise = p.refundAmountPaise ?? p.amountPaise;
  try {
    const refund = await getPaymentProvider().createRefund({
      providerPaymentId: p.providerPaymentId,
      amountPaise: refundAmountPaise,
      reason,
      expectedPriorRefundedPaise: 0,
    });
    // Conditional: a concurrent retry that also succeeded must not overwrite the first result
    const done = await prisma.bookingPrepayment.updateMany({
      where: { id: p.id, status: 'REFUND_PENDING' },
      data: {
        status: 'REFUNDED',
        providerRefundId: refund.providerRefundId,
        refundedAt: new Date(),
        refundAmountPaise,
      },
    });
    if (done.count === 0) return 'REFUNDED';
    await dispatchNotification({
      recipientUserId: p.customerUserId,
      category: 'PAYMENT',
      eventKey: 'payment.prepay_refunded',
      idempotencyKey: `payment.prepay_refunded:${p.id}`,
      titleKey: 'notifications.events.prepayRefundedTitle',
      bodyKey: 'notifications.events.prepayRefundedBody',
      params: { amount: formatInrFromPaise(refundAmountPaise) },
      actionUrl: '/customer/bookings',
    });
    return 'REFUNDED';
  } catch (err) {
    console.error('[prepay] refund failed; will retry', bookingId, err);
    return 'REFUND_PENDING';
  }
}

/**
 * Sends back a fee that had been retained (admin reversed a no-show). The booking's fee row must already be
 * REVERSED; the prepayment still shows retainedFeePaise > 0 until this succeeds, which makes the call
 * idempotent and retry-safe.
 */
export async function refundReversedRetainedFee(
  bookingId: string
): Promise<'REFUNDED' | 'PENDING' | 'NONE'> {
  const p = await prisma.bookingPrepayment.findUnique({ where: { bookingId } });
  if (!p || p.status !== 'REFUNDED' || p.retainedFeePaise <= 0 || !p.providerPaymentId) {
    return p && p.status === 'REFUNDED' && p.retainedFeePaise > 0 ? 'PENDING' : 'NONE';
  }
  const fee = await prisma.bookingCancellationFee.findUnique({ where: { bookingId } });
  if (!fee || fee.status !== 'REVERSED') return 'NONE';

  const amountPaise = p.retainedFeePaise;
  try {
    await getPaymentProvider().createRefund({
      providerPaymentId: p.providerPaymentId,
      amountPaise,
      reason: 'Cancellation fee reversed by admin',
      expectedPriorRefundedPaise: p.refundAmountPaise ?? p.amountPaise - amountPaise,
    });
    const done = await prisma.bookingPrepayment.updateMany({
      where: { id: p.id, retainedFeePaise: amountPaise, status: 'REFUNDED' },
      data: { retainedFeePaise: 0, refundAmountPaise: p.amountPaise },
    });
    if (done.count === 0) return 'REFUNDED';
    await dispatchNotification({
      recipientUserId: p.customerUserId,
      category: 'PAYMENT',
      eventKey: 'payment.fee_reversed_refunded',
      idempotencyKey: `payment.fee_reversed_refunded:${p.id}`,
      titleKey: 'notifications.events.bpFeeRefundedTitle',
      bodyKey: 'notifications.events.bpFeeRefundedBody',
      params: { amount: formatInrFromPaise(amountPaise) },
      actionUrl: '/customer/bookings',
    });
    return 'REFUNDED';
  } catch (err) {
    console.error('[prepay] fee reversal refund failed; will retry', bookingId, err);
    return 'PENDING';
  }
}

/** Retries refunds that could not be sent earlier (best effort; per customer, or platform-wide for the cron). */
export async function retryPendingPrepaymentRefunds(customerUserId?: string): Promise<number> {
  const pending = await prisma.bookingPrepayment.findMany({
    where: { ...(customerUserId ? { customerUserId } : {}), status: 'REFUND_PENDING' },
    select: { bookingId: true, refundReason: true },
    orderBy: { updatedAt: 'asc' },
    take: customerUserId ? 10 : 100,
  });
  for (const row of pending) {
    await refundPrepaymentForBooking(row.bookingId, row.refundReason ?? 'Refund retry');
  }
  return pending.length;
}

/** Cancels prepaid bookings whose payment was not completed in time (frees the driver's slot). */
export async function expireUnpaidPrepaidBookings(
  now: Date = new Date(),
  customerUserId?: string
): Promise<number> {
  const cutoff = new Date(now.getTime() - PREPAY_EXPIRY_MINUTES * 60_000);
  const stale = await prisma.booking.findMany({
    where: {
      prepayRequired: true,
      status: 'REQUESTED',
      createdAt: { lt: cutoff },
      ...(customerUserId ? { customerUserId } : {}),
      OR: [{ prepayment: { is: null } }, { prepayment: { status: 'CREATED' } }],
    },
    select: { id: true, customerUserId: true, status: true },
    take: 50,
  });
  let expired = 0;
  for (const b of stale) {
    try {
      await prisma.$transaction(
        async (tx) => {
          const fresh = await tx.booking.findUnique({
            where: { id: b.id },
            include: { prepayment: true },
          });
          if (!fresh || fresh.status !== 'REQUESTED') return;
          if (fresh.prepayment && fresh.prepayment.status !== 'CREATED') return;
          await tx.booking.update({
            where: { id: b.id },
            data: {
              status: 'CANCELLED',
              endReason: 'PAYMENT_NOT_COMPLETED',
              cancellationReason: 'Payment was not completed in time',
              cancelledAt: now,
              auditEvents: {
                create: {
                  actorUserId: b.customerUserId,
                  fromStatus: 'REQUESTED',
                  toStatus: 'CANCELLED',
                  reason: 'Payment was not completed in time',
                  correlationId: `prepay-expiry:${b.id}`,
                },
              },
            },
          });
          if (fresh.prepayment) {
            await tx.bookingPrepayment.update({
              where: { id: fresh.prepayment.id },
              data: { status: 'EXPIRED' },
            });
          }
          expired += 1;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      );
    } catch (err) {
      console.error('[prepay] expiry failed for booking', b.id, err);
    }
  }
  return expired;
}

/**
 * Inside the trip-completion transaction: turn a CAPTURED prepayment into the trip's Payment (CAPTURED)
 * and record the driver's earning ledger entry. Idempotent; does nothing when there is no prepayment.
 */
export async function settlePrepaymentOnTripCompletionInTx(
  tx: Prisma.TransactionClient,
  input: { bookingId: string; tripId: string }
): Promise<void> {
  const p = await tx.bookingPrepayment.findUnique({ where: { bookingId: input.bookingId } });
  if (!p || p.status !== 'CAPTURED') return;
  const existing = await tx.payment.findUnique({ where: { tripId: input.tripId } });
  if (existing) return;

  const snap = p.pricingSnapshotJson as { isDemoPricing?: boolean };
  const created = await tx.payment.create({
    data: {
      paymentRef: generatePaymentRef(),
      tripId: input.tripId,
      bookingId: input.bookingId,
      customerUserId: p.customerUserId,
      amountPaise: p.amountPaise,
      currency: p.currency,
      status: 'CAPTURED',
      provider: p.provider,
      providerOrderId: p.providerOrderId,
      providerPaymentId: p.providerPaymentId,
      pricingSnapshotJson: p.pricingSnapshotJson as Prisma.InputJsonValue,
      isDemoData: p.provider === 'test' || (snap.isDemoPricing ?? true),
      capturedAt: p.capturedAt ?? new Date(),
      auditEvents: {
        create: {
          eventType: 'PAYMENT_CAPTURED',
          fromStatus: null,
          toStatus: 'CAPTURED',
          outcome: 'SUCCESS',
          correlationId: `prepaid:${input.bookingId}`,
          metadataJson: { source: 'booking_prepayment', prepaymentId: p.id },
        },
      },
    },
  });

  await recordDriverEarningLedgerInTx(tx, {
    paymentId: created.id,
    tripId: input.tripId,
    bookingId: input.bookingId,
    grossAmountPaise: created.amountPaise,
  });
}

export { priceBooking as priceBookingForPrepayment };
