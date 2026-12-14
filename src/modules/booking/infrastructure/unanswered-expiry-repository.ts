import { Prisma } from '@/generated/prisma/client';
import { computeUnansweredExpiryAt } from '@/modules/booking/domain/booking-policy';
import { getBookingPolicySettings } from '@/modules/booking/infrastructure/booking-policy-settings';
import { dispatchNotification } from '@/modules/notifications';
import {
  refundPrepaymentForBooking,
  retryPendingPrepaymentRefunds,
  refundReversedRetainedFee,
} from '@/modules/payment/infrastructure/prepayment-repository';
import { prisma, withSerializableRetry } from '@/shared/database/prisma';

const MINUTE_MS = 60_000;
const REASON = 'Driver did not respond in time';

export interface ExpiryOptions {
  customerUserId?: string;
  driverUserId?: string;
  /** Batch limit (default 50). */
  limit?: number;
}

/**
 * Expires REQUESTED bookings whose prepayment is CAPTURED and that no driver answered, at
 * min(paidAt + paid_request_expiry_minutes, scheduledStart - paid_request_expiry_before_start_minutes):
 * CANCELLED / EXPIRED_UNANSWERED, full refund, both parties told.
 *
 * Idempotent and safe to run concurrently: each booking is closed in its own serializable transaction with a
 * conditional status update, and the prepayment is claimed CAPTURED -> REFUND_PENDING exactly once.
 */
export async function expireUnansweredPaidRequests(
  now: Date = new Date(),
  options: ExpiryOptions = {}
): Promise<number> {
  const settings = await getBookingPolicySettings();
  const ageCutoff = new Date(now.getTime() - settings.paidRequestExpiryMinutes * MINUTE_MS);
  const startCutoff = new Date(
    now.getTime() + settings.paidRequestExpiryBeforeStartMinutes * MINUTE_MS
  );
  const scope: Prisma.BookingWhereInput = {
    ...(options.customerUserId ? { customerUserId: options.customerUserId } : {}),
    ...(options.driverUserId ? { driverProfile: { userId: options.driverUserId } } : {}),
  };
  // Cheap superset in SQL; the exact minimum is re-evaluated per row with the pure function
  const candidates = await prisma.booking.findMany({
    where: {
      ...scope,
      status: 'REQUESTED',
      prepayRequired: true,
      prepayment: { is: { status: 'CAPTURED' } },
      OR: [
        { scheduledStartAt: { lte: startCutoff } },
        { prepayment: { is: { capturedAt: { lte: ageCutoff } } } },
        { prepayment: { is: { capturedAt: null } }, createdAt: { lte: ageCutoff } },
      ],
    },
    select: {
      id: true,
      scheduledStartAt: true,
      createdAt: true,
      prepayment: { select: { capturedAt: true } },
    },
    orderBy: { scheduledStartAt: 'asc' },
    take: options.limit ?? 50,
  });

  const dueIds = candidates
    .filter(
      (b) =>
        computeUnansweredExpiryAt({
          paidAt: b.prepayment?.capturedAt ?? b.createdAt,
          scheduledStartAt: b.scheduledStartAt,
          expiryMinutes: settings.paidRequestExpiryMinutes,
          beforeStartMinutes: settings.paidRequestExpiryBeforeStartMinutes,
        }).getTime() <= now.getTime()
    )
    .map((b) => b.id);

  let expired = 0;
  for (const id of dueIds) {
    try {
      const closed = await withSerializableRetry(() =>
        prisma.$transaction(
          async (tx) => {
            const fresh = await tx.booking.findUnique({
              where: { id },
              include: { prepayment: true, driverProfile: { select: { userId: true } } },
            });
            if (!fresh || fresh.status !== 'REQUESTED' || fresh.prepayment?.status !== 'CAPTURED') {
              return null;
            }
            const moved = await tx.booking.updateMany({
              where: { id, status: 'REQUESTED' },
              data: {
                status: 'CANCELLED',
                endReason: 'EXPIRED_UNANSWERED',
                cancellationReason: REASON,
                cancelledAt: now,
              },
            });
            if (moved.count !== 1) return null;
            const claimed = await tx.bookingPrepayment.updateMany({
              where: { id: fresh.prepayment.id, status: 'CAPTURED' },
              data: {
                status: 'REFUND_PENDING',
                refundReason: REASON,
                retainedFeePaise: 0,
                refundAmountPaise: fresh.prepayment.amountPaise,
              },
            });
            if (claimed.count !== 1) throw new Error('prepayment changed during expiry');
            await tx.bookingAuditEvent.create({
              data: {
                bookingId: id,
                actorUserId: null,
                fromStatus: 'REQUESTED',
                toStatus: 'CANCELLED',
                reason: REASON,
                correlationId: `unanswered-expiry:${id}`,
              },
            });
            return {
              bookingRef: fresh.bookingRef,
              customerUserId: fresh.customerUserId,
              driverUserId: fresh.driverProfile.userId,
            };
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
        )
      );
      if (!closed) continue;
      expired += 1;
      await refundPrepaymentForBooking(id, REASON);
      for (const [recipientUserId, actionUrl] of [
        [closed.customerUserId, '/customer/bookings'],
        [closed.driverUserId, '/driver'],
      ] as const) {
        await dispatchNotification({
          recipientUserId,
          category: 'BOOKING',
          eventKey: 'booking.expired_unanswered',
          idempotencyKey: `booking.expired_unanswered:${id}:${recipientUserId}`,
          titleKey:
            recipientUserId === closed.customerUserId
              ? 'notifications.events.bpExpiredCustomerTitle'
              : 'notifications.events.bpExpiredDriverTitle',
          bodyKey:
            recipientUserId === closed.customerUserId
              ? 'notifications.events.bpExpiredCustomerBody'
              : 'notifications.events.bpExpiredDriverBody',
          params: { bookingRef: closed.bookingRef },
          actionUrl,
        });
      }
    } catch (err) {
      console.error('[booking-expiry] failed for booking', id, err);
    }
  }
  return expired;
}

export interface BookingExpiryRunResult {
  expiredUnanswered: number;
  refundsRetried: number;
  feeRefundsResumed: number;
}

/** What the cron job does: expire, then push through any refund that is still pending. */
export async function runBookingExpiryJob(now: Date = new Date()): Promise<BookingExpiryRunResult> {
  const expiredUnanswered = await expireUnansweredPaidRequests(now, { limit: 200 });
  const refundsRetried = await retryPendingPrepaymentRefunds();
  const owed = await prisma.bookingPrepayment.findMany({
    where: {
      status: 'REFUNDED',
      retainedFeePaise: { gt: 0 },
      booking: { cancellationFee: { is: { status: 'REVERSED' } } },
    },
    select: { bookingId: true },
    take: 50,
  });
  let feeRefundsResumed = 0;
  for (const row of owed) {
    if ((await refundReversedRetainedFee(row.bookingId)) === 'REFUNDED') feeRefundsResumed += 1;
  }
  return { expiredUnanswered, refundsRetried, feeRefundsResumed };
}
