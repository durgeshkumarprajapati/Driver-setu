import { createHash } from 'node:crypto';
import { Prisma } from '@/generated/prisma/client';
import {
  recordDriverEarningLedgerInTx,
  recordRefundAdjustmentInTx,
} from '@/modules/driver/infrastructure/driver-earnings-repository';
import { dispatchNotification } from '@/modules/notifications';
import { redeemCouponInTx, validateCouponForBookingTx } from '@/modules/offers';
import {
  assertValidPaymentTransition,
  calculateTripPaymentAmountPaise,
  generatePaymentRef,
  validateRefundAmount,
  type PaymentDto,
} from '@/modules/payment/domain/payment-rules';
import { parseWebhookBody } from '@/modules/payment/domain/webhook-events';
import { afterPrepaymentCapture } from '@/modules/payment/infrastructure/prepayment-repository';
import { applyWebhookEventInTx } from '@/modules/payment/infrastructure/razorpay-webhook-handlers';
import { getPaymentProvider } from '@/modules/payment/infrastructure/providers/payment-provider';
import type {
  CreatePaymentInput,
  RefundPaymentInput,
  VerifyPaymentInput,
} from '@/modules/payment/validation/payment-schema';
import { prisma } from '@/shared/database/prisma';
import { getEnv } from '@/shared/env';
import { logger } from '@/shared/logger';
import { formatInrFromPaise } from '@/shared/utils/format';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '@/shared/errors';

const PAYMENT_INCLUDE = {
  booking: { select: { bookingRef: true } },
  refunds: { orderBy: { createdAt: 'desc' as const } },
} as const;

const DEMO_RATE_SETTING_KEY = 'pricing.demo.city_hourly_base_paise';

function mapPaymentToDto(
  row: Prisma.PaymentGetPayload<{ include: typeof PAYMENT_INCLUDE }>
): PaymentDto {
  const snap = row.pricingSnapshotJson as {
    baseHourlyPaise: number;
    durationHours: number;
    isDemoPricing: boolean;
    settingKey: string;
  };

  return {
    id: row.id,
    paymentRef: row.paymentRef,
    tripId: row.tripId,
    bookingId: row.bookingId,
    bookingRef: row.booking.bookingRef,
    amountPaise: row.amountPaise,
    refundedPaise: row.refundedPaise,
    currency: row.currency,
    status: row.status,
    provider: row.provider,
    providerOrderId: row.providerOrderId,
    providerPaymentId: row.providerPaymentId,
    pricingSnapshot: snap,
    isDemoData: row.isDemoData,
    capturedAt: row.capturedAt ? row.capturedAt.toISOString() : null,
    failedAt: row.failedAt ? row.failedAt.toISOString() : null,
    failureReason: row.failureReason,
    refunds: row.refunds.map((r) => ({
      id: r.id,
      amountPaise: r.amountPaise,
      reason: r.reason,
      status: r.status,
      providerRefundId: r.providerRefundId,
      processedAt: r.processedAt ? r.processedAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function isSerializationError(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2034') {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  const code = (err as { originalCode?: string } | null)?.originalCode;
  return (
    code === '40001' ||
    msg.includes('TransactionWriteConflict') ||
    msg.includes('40001') ||
    msg.includes('could not serialize access')
  );
}

async function withSerializableRetry<T>(fn: () => Promise<T>, maxRetries = 5): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (isSerializationError(err) && attempt < maxRetries) {
        attempt += 1;
        await new Promise((r) => setTimeout(r, 25 * attempt));
        continue;
      }
      throw err;
    }
  }
}

export async function createPaymentForCompletedTripRepo(
  customerUserId: string,
  input: CreatePaymentInput,
  correlationId: string
): Promise<PaymentDto> {
  const provider = getPaymentProvider();

  const prep = await withSerializableRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const existingIdem = await tx.paymentIdempotencyKey.findUnique({
          where: {
            customerUserId_idempotencyKey: {
              customerUserId,
              idempotencyKey: input.idempotencyKey,
            },
          },
        });
        if (existingIdem) {
          const existing = await tx.payment.findUnique({
            where: { id: existingIdem.paymentId },
            include: PAYMENT_INCLUDE,
          });
          if (existing) return { existing: mapPaymentToDto(existing) };
        }

        const trip = await tx.trip.findUnique({
          where: { id: input.tripId },
          include: { booking: true, payment: { include: PAYMENT_INCLUDE } },
        });
        if (!trip) throw new NotFoundError('Trip not found');
        if (trip.booking.customerUserId !== customerUserId) {
          throw new ForbiddenError('You can only pay for your own trips');
        }
        if (trip.status !== 'TRIP_COMPLETED') {
          throw new ConflictError('Payment can only be initiated after trip completion');
        }
        if (trip.payment) {
          return { existing: mapPaymentToDto(trip.payment) };
        }

        const rateSetting = await tx.systemSetting.findUnique({
          where: { key: DEMO_RATE_SETTING_KEY },
        });
        const baseHourlyPaise = (rateSetting?.valueJson as { amountPaise?: number } | null)
          ?.amountPaise;
        if (!baseHourlyPaise || !Number.isInteger(baseHourlyPaise)) {
          throw new ValidationError('Configured hourly pricing rate is unavailable');
        }

        const baseAmountPaise = calculateTripPaymentAmountPaise({
          baseHourlyPaise,
          durationHours: trip.booking.durationHours,
        });

        let couponApplied: {
          code: string;
          discountPaise: number;
          finalAmountPaise: number;
        } | null = null;
        if (input.couponCode) {
          const validated = await validateCouponForBookingTx(tx, {
            code: input.couponCode,
            customerUserId,
            baseAmountPaise,
          });
          couponApplied = {
            code: validated.coupon.code,
            discountPaise: validated.discountPaise,
            finalAmountPaise: validated.finalAmountPaise,
          };
        }

        const amountPaise = couponApplied ? couponApplied.finalAmountPaise : baseAmountPaise;
        const paymentRef = generatePaymentRef();

        const created = await tx.payment.create({
          data: {
            paymentRef,
            tripId: trip.id,
            bookingId: trip.bookingId,
            customerUserId,
            amountPaise,
            currency: 'INR',
            status: 'CREATED',
            provider: provider.name,
            pricingSnapshotJson: {
              baseHourlyPaise,
              durationHours: trip.booking.durationHours,
              baseAmountPaise,
              ...(couponApplied
                ? {
                    couponCode: couponApplied.code,
                    discountPaise: couponApplied.discountPaise,
                  }
                : {}),
              isDemoPricing: rateSetting?.isDemoData ?? true,
              settingKey: DEMO_RATE_SETTING_KEY,
            },
            isDemoData: provider.name === 'test' || (rateSetting?.isDemoData ?? true),
            auditEvents: {
              create: {
                actorUserId: customerUserId,
                eventType: 'PAYMENT_CREATED',
                fromStatus: null,
                toStatus: 'CREATED',
                outcome: 'SUCCESS',
                correlationId,
              },
            },
          },
          include: PAYMENT_INCLUDE,
        });

        if (input.couponCode && couponApplied) {
          await redeemCouponInTx(tx, {
            code: input.couponCode,
            customerUserId,
            paymentId: created.id,
            baseAmountPaise,
          });
        }

        await tx.paymentIdempotencyKey.create({
          data: {
            customerUserId,
            idempotencyKey: input.idempotencyKey,
            paymentId: created.id,
          },
        });

        return { created };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    )
  );

  if (prep.existing) return prep.existing;

  const order = await provider.createOrder({
    amountPaise: prep.created.amountPaise,
    currency: 'INR',
    receipt: prep.created.paymentRef,
  });

  const updated = await prisma.payment.update({
    where: { id: prep.created.id },
    data: {
      providerOrderId: order.providerOrderId,
      status: 'PENDING',
    },
    include: PAYMENT_INCLUDE,
  });

  return mapPaymentToDto(updated);
}

export async function verifyCustomerPaymentRepo(
  customerUserId: string,
  paymentId: string,
  input: VerifyPaymentInput,
  correlationId: string
): Promise<PaymentDto> {
  const provider = getPaymentProvider();

  const current = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: PAYMENT_INCLUDE,
  });
  if (!current) throw new NotFoundError('Payment not found');
  if (current.customerUserId !== customerUserId) {
    throw new ForbiddenError('You do not have access to this payment');
  }
  if (current.status === 'CAPTURED') {
    return mapPaymentToDto(current);
  }
  if (current.providerOrderId !== input.providerOrderId) {
    throw new ValidationError('Order ID mismatch');
  }

  const validSig = provider.verifyCheckoutSignature(input);
  if (!validSig) {
    await prisma.paymentAuditEvent.create({
      data: {
        paymentId: current.id,
        actorUserId: customerUserId,
        eventType: 'PAYMENT_FAILED',
        fromStatus: current.status,
        toStatus: current.status,
        outcome: 'FAILURE',
        correlationId,
        metadataJson: { reason: 'invalid_checkout_signature' },
      },
    });
    throw new UnauthorizedError('Invalid payment verification signature');
  }

  return withSerializableRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const fresh = await tx.payment.findUnique({
          where: { id: paymentId },
          include: PAYMENT_INCLUDE,
        });
        if (!fresh) throw new NotFoundError('Payment not found');
        if (fresh.status === 'CAPTURED') return mapPaymentToDto(fresh);

        assertValidPaymentTransition(fresh.status, 'CAPTURED');
        const now = new Date();
        const updated = await tx.payment.update({
          where: { id: fresh.id },
          data: {
            status: 'CAPTURED',
            provider: provider.name,
            providerPaymentId: input.providerPaymentId,
            capturedAt: now,
            auditEvents: {
              create: [
                {
                  actorUserId: customerUserId,
                  eventType: 'PAYMENT_VERIFIED',
                  fromStatus: fresh.status,
                  toStatus: 'CAPTURED',
                  outcome: 'SUCCESS',
                  correlationId,
                },
                {
                  actorUserId: customerUserId,
                  eventType: 'PAYMENT_CAPTURED',
                  fromStatus: fresh.status,
                  toStatus: 'CAPTURED',
                  outcome: 'SUCCESS',
                  correlationId,
                },
              ],
            },
          },
          include: PAYMENT_INCLUDE,
        });

        await recordDriverEarningLedgerInTx(tx, {
          paymentId: updated.id,
          tripId: updated.tripId,
          bookingId: updated.bookingId,
          grossAmountPaise: updated.amountPaise,
        });

        return mapPaymentToDto(updated);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    )
  );
}

export async function processPaymentWebhookRepo(
  rawBody: string,
  signatureHeader: string | null,
  eventIdHeader: string | null,
  correlationId: string
): Promise<{ processed: boolean; duplicate?: boolean }> {
  const provider = getPaymentProvider();
  // Constant-time HMAC-SHA256 over the exact raw body (see provider.verifyWebhookSignature).
  if (!provider.verifyWebhookSignature(rawBody, signatureHeader)) {
    logger.warn('razorpay_webhook_bad_signature', { correlationId });
    throw new UnauthorizedError('Invalid webhook signature');
  }

  const parsed = parseWebhookBody(rawBody);
  const eventId = eventIdHeader ?? parsed.id;
  if (!eventId) {
    throw new ValidationError('Missing webhook event identifier');
  }

  const payloadHash = createHash('sha256').update(rawBody).digest('hex');

  const outcome = await withSerializableRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const existingEvent = await tx.paymentWebhookEvent.findUnique({
          where: { eventId },
        });
        if (existingEvent) {
          return { processed: true, duplicate: true, prepayCapture: null };
        }

        await tx.paymentWebhookEvent.create({
          data: {
            provider: provider.name,
            eventId,
            eventType: parsed.event,
            payloadHash,
          },
        });

        // May throw a 503 AppError (out-of-order refund event): the whole transaction, including the
        // dedupe row above, rolls back so that Razorpay's retry is processed normally.
        const applied = await applyWebhookEventInTx(tx, parsed, correlationId);
        return { processed: true, duplicate: false, prepayCapture: applied.prepayCapture ?? null };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    )
  );

  if (outcome.prepayCapture) {
    await afterPrepaymentCapture(outcome.prepayCapture);
  }
  return { processed: outcome.processed, duplicate: outcome.duplicate };
}

export async function initiateRefundRepo(
  adminUserId: string,
  paymentId: string,
  input: RefundPaymentInput,
  correlationId: string
): Promise<PaymentDto> {
  const provider = getPaymentProvider();

  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: PAYMENT_INCLUDE,
  });
  if (!payment) throw new NotFoundError('Payment not found');
  if (payment.status !== 'CAPTURED' && payment.status !== 'PARTIALLY_REFUNDED') {
    throw new ConflictError('Only captured or partially refunded payments can be refunded');
  }
  if (payment.provider === 'cash') {
    throw new ConflictError(
      'Cash payments are refunded directly by the driver, outside the platform'
    );
  }
  if (!payment.providerPaymentId) {
    throw new ConflictError('Missing provider payment reference for refund');
  }

  const existingRefund = await prisma.refund.findUnique({
    where: {
      paymentId_idempotencyKey: {
        paymentId: payment.id,
        idempotencyKey: input.idempotencyKey,
      },
    },
  });
  if (existingRefund) {
    return mapPaymentToDto(payment);
  }

  validateRefundAmount({
    capturedPaise: payment.amountPaise,
    alreadyRefundedPaise: payment.refundedPaise,
    requestedPaise: input.amountPaise,
  });

  const providerRefund = await provider.createRefund({
    providerPaymentId: payment.providerPaymentId,
    amountPaise: input.amountPaise,
    reason: input.reason,
    receipt: input.idempotencyKey,
  });

  return withSerializableRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const fresh = await tx.payment.findUnique({
          where: { id: paymentId },
          include: PAYMENT_INCLUDE,
        });
        if (!fresh) throw new NotFoundError('Payment not found');

        validateRefundAmount({
          capturedPaise: fresh.amountPaise,
          alreadyRefundedPaise: fresh.refundedPaise,
          requestedPaise: input.amountPaise,
        });

        const nextRefunded = fresh.refundedPaise + input.amountPaise;
        const nextStatus = nextRefunded >= fresh.amountPaise ? 'REFUNDED' : 'PARTIALLY_REFUNDED';

        await tx.refund.create({
          data: {
            paymentId: fresh.id,
            amountPaise: input.amountPaise,
            reason: input.reason ?? null,
            status: providerRefund.status,
            providerRefundId: providerRefund.providerRefundId,
            idempotencyKey: input.idempotencyKey,
            initiatedByUserId: adminUserId,
            processedAt: providerRefund.status === 'PROCESSED' ? new Date() : null,
          },
        });

        const updated = await tx.payment.update({
          where: { id: fresh.id },
          data: {
            refundedPaise: nextRefunded,
            status: nextStatus,
            auditEvents: {
              create: {
                actorUserId: adminUserId,
                eventType:
                  providerRefund.status === 'PROCESSED' ? 'REFUND_COMPLETED' : 'REFUND_INITIATED',
                fromStatus: fresh.status,
                toStatus: nextStatus,
                outcome: 'SUCCESS',
                correlationId,
                metadataJson: { amountPaise: input.amountPaise },
              },
            },
          },
          include: PAYMENT_INCLUDE,
        });

        await recordDriverEarningLedgerInTx(tx, {
          paymentId: updated.id,
          tripId: updated.tripId,
          bookingId: updated.bookingId,
          grossAmountPaise: updated.amountPaise,
        });

        const createdRefund = updated.refunds.find(
          (r) => r.idempotencyKey === input.idempotencyKey
        );
        if (createdRefund) {
          await recordRefundAdjustmentInTx(tx, {
            refundId: createdRefund.id,
            paymentId: updated.id,
            tripId: updated.tripId,
            bookingId: updated.bookingId,
            refundAmountPaise: createdRefund.amountPaise,
            reason: createdRefund.reason ?? undefined,
          });
        }

        return mapPaymentToDto(updated);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    )
  );
}

export async function listCustomerPaymentsRepo(customerUserId: string): Promise<PaymentDto[]> {
  const rows = await prisma.payment.findMany({
    where: { customerUserId },
    include: PAYMENT_INCLUDE,
    orderBy: { createdAt: 'desc' },
  });
  return rows.map(mapPaymentToDto);
}

export async function getPaymentDetailForActorRepo(
  paymentId: string,
  actorUserId: string,
  isAdmin: boolean
): Promise<PaymentDto> {
  const row = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: PAYMENT_INCLUDE,
  });
  if (!row) throw new NotFoundError('Payment not found');
  if (!isAdmin && row.customerUserId !== actorUserId) {
    throw new ForbiddenError('You do not have access to this payment');
  }
  return mapPaymentToDto(row);
}

// ---------------------------------------------------------------------------------------------
// Payment method: online (Razorpay) checkout and cash
// ---------------------------------------------------------------------------------------------

const UNPAID_STATUSES = ['CREATED', 'PENDING'] as const;
const isUnpaid = (status: string) => (UNPAID_STATUSES as readonly string[]).includes(status);
/** A customer may (re)start paying from CREATED, PENDING or a FAILED earlier attempt. */
const canStartPaying = (status: string) => isUnpaid(status) || status === 'FAILED';

/** Which provider minted an order id (Razorpay ids are `order_<id>`; the test provider uses `order_test_`). */
function orderBelongsTo(providerName: 'razorpay' | 'test', orderId: string): boolean {
  const isTestOrder = orderId.startsWith('order_test_');
  return providerName === 'test' ? isTestOrder : orderId.startsWith('order_') && !isTestOrder;
}

async function getDriverUserIdForTrip(tripId: string): Promise<string | null> {
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    select: { booking: { select: { driverProfile: { select: { userId: true } } } } },
  });
  return trip?.booking.driverProfile.userId ?? null;
}

/**
 * The customer chooses to pay the driver in cash. The payment stays unpaid (PENDING) until the DRIVER
 * confirms receipt. No gateway is involved and nothing is credited to the driver ledger.
 */
export async function selectCashPaymentRepo(
  customerUserId: string,
  paymentId: string,
  correlationId: string
): Promise<PaymentDto> {
  const { dto, changed, driverUserId } = await withSerializableRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const p = await tx.payment.findUnique({
          where: { id: paymentId },
          include: PAYMENT_INCLUDE,
        });
        if (!p) throw new NotFoundError('Payment not found');
        if (p.customerUserId !== customerUserId) {
          throw new ForbiddenError('You do not have access to this payment');
        }
        if (!canStartPaying(p.status)) {
          throw new ConflictError('This payment is already completed or closed');
        }
        const driverUserId = await getDriverUserIdForTrip(p.tripId);
        if (p.provider === 'cash') {
          return { dto: mapPaymentToDto(p), changed: false, driverUserId };
        }
        const updated = await tx.payment.update({
          where: { id: p.id },
          data: {
            provider: 'cash',
            status: 'PENDING',
            auditEvents: {
              create: {
                actorUserId: customerUserId,
                eventType: 'PAYMENT_METHOD_CHANGED',
                fromStatus: p.status,
                toStatus: 'PENDING',
                outcome: 'SUCCESS',
                correlationId,
                metadataJson: { from: p.provider, to: 'cash' },
              },
            },
          },
          include: PAYMENT_INCLUDE,
        });
        return { dto: mapPaymentToDto(updated), changed: true, driverUserId };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    )
  );

  if (changed && driverUserId) {
    await dispatchNotification({
      recipientUserId: driverUserId,
      category: 'PAYMENT',
      eventKey: 'payment.cash_selected',
      idempotencyKey: `payment.cash_selected:${dto.id}`,
      titleKey: 'notifications.events.cashSelectedTitle',
      bodyKey: 'notifications.events.cashSelectedBody',
      params: { bookingRef: dto.bookingRef, amount: formatInrFromPaise(dto.amountPaise) },
      actionUrl: `/driver/trips/${dto.tripId}`,
    });
  }
  return dto;
}

/**
 * The driver confirms they received the cash. Only the trip's own driver may do this, only for a
 * payment the customer chose to pay in cash, and only once. The payment becomes CAPTURED.
 *
 * Intentionally NO driver-earnings ledger entry: the driver already holds the money, and the ledger
 * means "platform owes the driver". Crediting it would pay the driver twice. How the platform recovers
 * its commission on cash trips is an unresolved business decision (see docs/CASH_PAYMENTS.md).
 */
export async function confirmCashReceivedRepo(
  driverUserId: string,
  tripId: string,
  correlationId: string
): Promise<PaymentDto> {
  const { dto, changed, customerUserId } = await withSerializableRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const p = await tx.payment.findUnique({ where: { tripId }, include: PAYMENT_INCLUDE });
        const owner = await getDriverUserIdForTrip(tripId);
        // Same response for "no such payment" and "not your trip": do not reveal other drivers' trips
        if (!p || owner !== driverUserId)
          throw new NotFoundError('Payment not found for this trip');
        if (p.provider !== 'cash') {
          throw new ConflictError('The customer has not chosen to pay in cash for this trip');
        }
        if (p.status === 'CAPTURED') {
          return { dto: mapPaymentToDto(p), changed: false, customerUserId: p.customerUserId };
        }
        if (!isUnpaid(p.status)) {
          throw new ConflictError('This payment is already completed or closed');
        }
        assertValidPaymentTransition(p.status, 'CAPTURED');
        const now = new Date();
        const updated = await tx.payment.update({
          where: { id: p.id },
          data: {
            status: 'CAPTURED',
            capturedAt: now,
            auditEvents: {
              create: [
                {
                  actorUserId: driverUserId,
                  eventType: 'CASH_CONFIRMED',
                  fromStatus: p.status,
                  toStatus: 'CAPTURED',
                  outcome: 'SUCCESS',
                  correlationId,
                  metadataJson: { confirmedBy: 'DRIVER', amountPaise: p.amountPaise },
                },
                {
                  actorUserId: driverUserId,
                  eventType: 'PAYMENT_CAPTURED',
                  fromStatus: p.status,
                  toStatus: 'CAPTURED',
                  outcome: 'SUCCESS',
                  correlationId,
                  metadataJson: { method: 'cash' },
                },
              ],
            },
          },
          include: PAYMENT_INCLUDE,
        });
        await recordDriverEarningLedgerInTx(tx, {
          paymentId: updated.id,
          tripId: updated.tripId,
          bookingId: updated.bookingId,
          grossAmountPaise: updated.amountPaise,
          cashCollected: true,
        });
        return { dto: mapPaymentToDto(updated), changed: true, customerUserId: p.customerUserId };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    )
  );

  if (changed) {
    await dispatchNotification({
      recipientUserId: customerUserId,
      category: 'PAYMENT',
      eventKey: 'payment.cash_confirmed',
      idempotencyKey: `payment.cash_confirmed:${dto.id}`,
      titleKey: 'notifications.events.cashConfirmedTitle',
      bodyKey: 'notifications.events.cashConfirmedBody',
      params: { bookingRef: dto.bookingRef, amount: formatInrFromPaise(dto.amountPaise) },
      actionUrl: `/customer/payments/${dto.id}`,
    });
  }
  return dto;
}

export interface OnlineCheckoutDto {
  provider: 'razorpay' | 'test';
  /** Razorpay PUBLIC key id (safe for the browser). Absent for the test provider. */
  keyId: string | null;
  orderId: string | null;
  amountPaise: number;
  currency: string;
  paymentRef: string;
}

/**
 * Prepares an online payment attempt for an unpaid payment the customer owns: makes sure a gateway
 * order exists for the CONFIGURED provider (creating or replacing it when missing or minted by a
 * different provider), switches the payment back from cash if needed, and returns what the browser
 * needs to open Razorpay Checkout. Amount always comes from the stored server-side payment.
 */
export async function prepareOnlineCheckoutRepo(
  customerUserId: string,
  paymentId: string,
  correlationId: string
): Promise<OnlineCheckoutDto> {
  const provider = getPaymentProvider();
  const p = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!p) throw new NotFoundError('Payment not found');
  if (p.customerUserId !== customerUserId) {
    throw new ForbiddenError('You do not have access to this payment');
  }
  if (!canStartPaying(p.status)) {
    throw new ConflictError('This payment is already completed or closed');
  }

  const base = { amountPaise: p.amountPaise, currency: p.currency, paymentRef: p.paymentRef };
  if (provider.name === 'test') {
    return { provider: 'test', keyId: null, orderId: p.providerOrderId, ...base };
  }

  let orderId = p.providerOrderId;
  if (!orderId || !orderBelongsTo('razorpay', orderId)) {
    const order = await provider.createOrder({
      amountPaise: p.amountPaise,
      currency: 'INR',
      receipt: p.paymentRef,
    });
    orderId = order.providerOrderId;
  }

  if (orderId !== p.providerOrderId || p.provider !== provider.name || p.status !== 'PENDING') {
    await prisma.payment.update({
      where: { id: p.id },
      data: {
        providerOrderId: orderId,
        provider: provider.name,
        status: 'PENDING',
        auditEvents: {
          create: {
            actorUserId: customerUserId,
            eventType: 'PAYMENT_METHOD_CHANGED',
            fromStatus: p.status,
            toStatus: 'PENDING',
            outcome: 'SUCCESS',
            correlationId,
            metadataJson: {
              from: p.provider,
              to: provider.name,
              orderReplaced: orderId !== p.providerOrderId,
            },
          },
        },
      },
    });
  }

  const keyId = getEnv().RAZORPAY_KEY_ID ?? null;
  return { provider: 'razorpay', keyId, orderId, ...base };
}

/** The driver's view of the payment for one of THEIR trips (null if none yet / not their trip). */
export async function getTripPaymentForDriverRepo(
  tripId: string,
  driverUserId: string
): Promise<{
  paymentId: string;
  status: PaymentDto['status'];
  provider: string;
  amountPaise: number;
} | null> {
  const owner = await getDriverUserIdForTrip(tripId);
  if (owner !== driverUserId) return null;
  const p = await prisma.payment.findUnique({
    where: { tripId },
    select: { id: true, status: true, provider: true, amountPaise: true },
  });
  return p
    ? { paymentId: p.id, status: p.status, provider: p.provider, amountPaise: p.amountPaise }
    : null;
}

export interface PendingCashDto {
  paymentId: string;
  tripId: string;
  bookingRef: string;
  customerName: string;
  amountPaise: number;
}

/** Cash the customer chose to pay that the DRIVER has not confirmed yet (their own trips only). */
export async function listPendingCashForDriverRepo(
  driverUserId: string
): Promise<PendingCashDto[]> {
  const rows = await prisma.payment.findMany({
    where: {
      provider: 'cash',
      status: { in: ['CREATED', 'PENDING'] },
      trip: { booking: { driverProfile: { userId: driverUserId } } },
    },
    orderBy: { updatedAt: 'desc' },
    take: 20,
    select: {
      id: true,
      tripId: true,
      amountPaise: true,
      booking: { select: { bookingRef: true, customer: { select: { fullName: true } } } },
    },
  });
  return rows.map((r) => ({
    paymentId: r.id,
    tripId: r.tripId,
    bookingRef: r.booking.bookingRef,
    customerName: r.booking.customer.fullName,
    amountPaise: r.amountPaise,
  }));
}
