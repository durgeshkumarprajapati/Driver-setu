import type { Prisma } from '@/generated/prisma/client';
import { recordDriverEarningLedgerInTx } from '@/modules/driver/infrastructure/driver-earnings-repository';
import {
  amountMatches,
  isHandledEvent,
  isWithinRefundRetryWindow,
  type ParsedWebhook,
} from '@/modules/payment/domain/webhook-events';
import { handlePrepaymentWebhookInTx } from '@/modules/payment/infrastructure/prepayment-repository';
import { AppError } from '@/shared/errors';
import { logger } from '@/shared/logger';

/** What happened to a webhook event. `prepayCapture` must be passed to afterPrepaymentCapture after commit. */
export interface WebhookOutcome {
  result: 'applied' | 'noop' | 'ignored' | 'mismatch';
  prepayCapture?: {
    changed: boolean;
    bookingId: string;
    bookingStatus: string;
    driverUserId: string;
  } | null;
}

const PRE_CAPTURE = ['CREATED', 'PENDING', 'AUTHORIZED'] as const;

function mismatch(kind: string, ctx: Record<string, unknown>): WebhookOutcome {
  // Alert-able: search logs for "razorpay_webhook_amount_mismatch".
  logger.error('razorpay_webhook_amount_mismatch', { kind, ...ctx });
  return { result: 'mismatch' };
}

function retryLater(message: string): never {
  // Non-2xx makes Razorpay retry (with back-off, for up to 24h). The surrounding transaction rolls back,
  // including the dedupe row, so the retry is processed normally.
  throw new AppError('INTERNAL_ERROR', message, 503);
}

/** Apply one verified, de-duplicated webhook event inside the caller's transaction. */
export async function applyWebhookEventInTx(
  tx: Prisma.TransactionClient,
  evt: ParsedWebhook,
  correlationId: string,
  nowMs: number = Date.now()
): Promise<WebhookOutcome> {
  if (!isHandledEvent(evt.event)) {
    logger.info('razorpay_webhook_unknown_event', { event: evt.event, eventId: evt.id });
    return { result: 'ignored' };
  }
  if (evt.event.startsWith('refund.')) return applyRefundEvent(tx, evt, correlationId, nowMs);
  return applyPaymentEvent(tx, evt, correlationId);
}

async function applyPaymentEvent(
  tx: Prisma.TransactionClient,
  evt: ParsedWebhook,
  correlationId: string
): Promise<WebhookOutcome> {
  const orderId = evt.payment?.order_id;
  const providerPaymentId = evt.payment?.id;
  if (!orderId) {
    logger.warn('razorpay_webhook_no_order', { event: evt.event });
    return { result: 'ignored' };
  }

  const payment = await tx.payment.findUnique({ where: { providerOrderId: orderId } });
  if (payment) {
    if (evt.event === 'payment.captured') {
      if (
        payment.status === 'CAPTURED' ||
        !([...PRE_CAPTURE, 'FAILED'] as string[]).includes(payment.status)
      ) {
        return { result: 'noop' };
      }
      if (!amountMatches(payment.amountPaise, evt.payment?.amount, evt.payment?.currency)) {
        return mismatch('payment.captured', {
          paymentId: payment.id,
          expectedPaise: payment.amountPaise,
          actualPaise: evt.payment?.amount,
          currency: evt.payment?.currency,
        });
      }
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: 'CAPTURED',
          providerPaymentId: providerPaymentId ?? payment.providerPaymentId,
          capturedAt: new Date(),
          failedAt: null,
          failureReason: null,
          auditEvents: {
            create: {
              eventType: 'WEBHOOK_PROCESSED',
              fromStatus: payment.status,
              toStatus: 'CAPTURED',
              outcome: 'SUCCESS',
              correlationId,
              metadataJson: { event: evt.event },
            },
          },
        },
      });
      await recordDriverEarningLedgerInTx(tx, {
        paymentId: payment.id,
        tripId: payment.tripId,
        bookingId: payment.bookingId,
        grossAmountPaise: payment.amountPaise,
      });
      return { result: 'applied' };
    }

    // payment.failed: only an attempt that has not been captured can fail.
    if (!(PRE_CAPTURE as readonly string[]).includes(payment.status)) return { result: 'noop' };
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: 'FAILED',
        failedAt: new Date(),
        failureReason: evt.payment?.error_description ?? 'Payment failed',
        auditEvents: {
          create: {
            eventType: 'PAYMENT_FAILED',
            fromStatus: payment.status,
            toStatus: 'FAILED',
            outcome: 'FAILURE',
            correlationId,
            metadataJson: { event: evt.event },
          },
        },
      },
    });
    return { result: 'applied' };
  }

  // Not a post-trip payment: it may be a booking prepayment.
  const prepay = await tx.bookingPrepayment.findUnique({ where: { providerOrderId: orderId } });
  if (!prepay) {
    logger.warn('razorpay_webhook_unknown_order', { event: evt.event });
    return { result: 'ignored' };
  }
  if (evt.event === 'payment.failed') {
    // The Razorpay order stays payable after a failed attempt, so the prepayment stays CREATED.
    return { result: 'noop' };
  }
  if (!amountMatches(prepay.amountPaise, evt.payment?.amount, evt.payment?.currency)) {
    return mismatch('payment.captured', {
      prepaymentId: prepay.id,
      expectedPaise: prepay.amountPaise,
      actualPaise: evt.payment?.amount,
      currency: evt.payment?.currency,
    });
  }
  if (prepay.status === 'CREATED') {
    const prepayCapture = await handlePrepaymentWebhookInTx(
      tx,
      evt.event,
      orderId,
      providerPaymentId
    );
    return { result: 'applied', prepayCapture };
  }
  if (prepay.status === 'EXPIRED') {
    // The customer paid after the unpaid booking was expired/cancelled: take the money into the
    // prepayment so the normal "booking closed" path refunds it in full.
    const booking = await tx.booking.findUnique({
      where: { id: prepay.bookingId },
      include: { driverProfile: { select: { userId: true } } },
    });
    if (!booking) return { result: 'ignored' };
    await tx.bookingPrepayment.update({
      where: { id: prepay.id },
      data: {
        status: 'CAPTURED',
        capturedAt: new Date(),
        providerPaymentId: providerPaymentId ?? prepay.providerPaymentId,
      },
    });
    logger.warn('razorpay_webhook_capture_after_expiry', { prepaymentId: prepay.id });
    return {
      result: 'applied',
      prepayCapture: {
        changed: true,
        bookingId: booking.id,
        bookingStatus: booking.status as string,
        driverUserId: booking.driverProfile.userId,
      },
    };
  }
  return { result: 'noop' };
}

async function applyRefundEvent(
  tx: Prisma.TransactionClient,
  evt: ParsedWebhook,
  correlationId: string,
  nowMs: number
): Promise<WebhookOutcome> {
  const refund = evt.refund;
  const providerRefundId = refund?.id;
  const providerPaymentId = refund?.payment_id ?? evt.payment?.id;
  if (!providerRefundId) {
    logger.warn('razorpay_webhook_refund_without_id', { event: evt.event });
    return { result: 'ignored' };
  }
  const settled = evt.event === 'refund.processed' || evt.event === 'refund.failed';

  // 1) A refund we created for a post-trip payment.
  const row = await tx.refund.findUnique({
    where: { providerRefundId },
    include: { payment: true },
  });
  if (row) {
    if (evt.event === 'refund.created') return { result: 'noop' };
    if (!amountMatches(row.amountPaise, refund?.amount, refund?.currency)) {
      return mismatch(evt.event, {
        refundId: row.id,
        expectedPaise: row.amountPaise,
        actualPaise: refund?.amount,
      });
    }
    if (evt.event === 'refund.processed') {
      if (row.status !== 'PENDING') return { result: 'noop' };
      await tx.refund.update({
        where: { id: row.id },
        data: { status: 'PROCESSED', processedAt: new Date() },
      });
      await tx.paymentAuditEvent.create({
        data: {
          paymentId: row.paymentId,
          eventType: 'REFUND_COMPLETED',
          fromStatus: row.payment.status,
          toStatus: row.payment.status,
          outcome: 'SUCCESS',
          correlationId,
          metadataJson: { event: evt.event, refundId: row.id },
        },
      });
      return { result: 'applied' };
    }
    // refund.failed
    if (row.status === 'FAILED') return { result: 'noop' };
    const refundedPaise = Math.max(0, row.payment.refundedPaise - row.amountPaise);
    const nextStatus = refundedPaise === 0 ? 'CAPTURED' : 'PARTIALLY_REFUNDED';
    await tx.refund.update({
      where: { id: row.id },
      data: { status: 'FAILED', processedAt: null },
    });
    await tx.payment.update({
      where: { id: row.paymentId },
      data: { refundedPaise, status: nextStatus },
    });
    await tx.paymentAuditEvent.create({
      data: {
        paymentId: row.paymentId,
        eventType: 'REFUND_FAILED',
        fromStatus: row.payment.status,
        toStatus: nextStatus,
        outcome: 'FAILURE',
        correlationId,
        metadataJson: { event: evt.event, refundId: row.id },
      },
    });
    const adj = await tx.driverEarningLedgerEntry.findUnique({ where: { refundId: row.id } });
    if (adj && !adj.payoutId) {
      await tx.driverEarningLedgerEntry.delete({ where: { id: adj.id } });
    } else if (adj) {
      logger.error('razorpay_webhook_refund_failed_after_payout', { refundId: row.id });
    }
    logger.error('razorpay_webhook_refund_failed', { refundId: row.id, paymentId: row.paymentId });
    return { result: 'applied' };
  }

  // 2) Our refund row does not exist (yet) for a post-trip payment.
  const payment = providerPaymentId
    ? await tx.payment.findUnique({ where: { providerPaymentId } })
    : null;
  if (payment) {
    if (!settled) return { result: 'noop' };
    if (isWithinRefundRetryWindow(refund?.created_at, nowMs)) {
      retryLater('Refund not recorded yet; retry later');
    }
    logger.error('razorpay_webhook_refund_unmatched', { event: evt.event, paymentId: payment.id });
    return { result: 'ignored' };
  }

  // 3) A refund for a booking prepayment (matched by payment id; its refund id is stored after the call).
  const prepay = providerPaymentId
    ? await tx.bookingPrepayment.findUnique({ where: { providerPaymentId } })
    : null;
  if (!prepay) {
    logger.warn('razorpay_webhook_refund_unknown_payment', { event: evt.event });
    return { result: 'ignored' };
  }
  if (evt.event === 'refund.created') return { result: 'noop' };
  const expected = prepay.refundAmountPaise ?? prepay.amountPaise - prepay.retainedFeePaise;
  if (!amountMatches(expected, refund?.amount, refund?.currency)) {
    return mismatch(evt.event, {
      prepaymentId: prepay.id,
      expectedPaise: expected,
      actualPaise: refund?.amount,
    });
  }
  if (evt.event === 'refund.processed') {
    if (prepay.status === 'REFUND_PENDING' || prepay.status === 'REFUNDED') {
      if (prepay.status === 'REFUNDED' && prepay.providerRefundId === providerRefundId) {
        return { result: 'noop' };
      }
      await tx.bookingPrepayment.update({
        where: { id: prepay.id },
        data: {
          status: 'REFUNDED',
          providerRefundId,
          refundedAt: prepay.refundedAt ?? new Date(),
        },
      });
      return { result: 'applied' };
    }
    logger.error('razorpay_webhook_prepay_refund_unexpected_state', {
      prepaymentId: prepay.id,
      status: prepay.status,
    });
    return { result: 'ignored' };
  }
  // refund.failed: put it back in the retry queue (retryPendingPrepaymentRefunds picks REFUND_PENDING up).
  if (prepay.status === 'REFUNDED' || prepay.status === 'REFUND_PENDING') {
    await tx.bookingPrepayment.update({
      where: { id: prepay.id },
      data: { status: 'REFUND_PENDING', providerRefundId: null, refundedAt: null },
    });
    logger.error('razorpay_webhook_prepay_refund_failed', { prepaymentId: prepay.id });
    return { result: 'applied' };
  }
  return { result: 'ignored' };
}
