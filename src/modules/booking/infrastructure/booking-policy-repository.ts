import {
  Prisma,
  type BookingEndReason,
  type CancellationFeeKind,
  type UserRole,
} from '@/generated/prisma/client';
import {
  COMMISSION_COMMERCIAL_KEY,
  COMMISSION_DEMO_KEY,
  computeFeePaise,
  driverCancelEarnsStrike,
  evaluateCustomerCancel,
  evaluateCustomerNoShowReport,
  evaluateDriverNoShowReport,
  resolveCommissionSnapshot,
  splitFee,
  type CancelEvaluation,
  type NoShowEligibility,
  type NoShowReasonCode,
} from '@/modules/booking/domain/booking-policy';
import type { BookingDto } from '@/modules/booking/domain/booking-rules';
import {
  BOOKING_INCLUDE,
  mapBookingToDto,
} from '@/modules/booking/infrastructure/booking-repository';
import { getBookingPolicySettings } from '@/modules/booking/infrastructure/booking-policy-settings';
import { dispatchNotification } from '@/modules/notifications';
import {
  refundPrepaymentForBooking,
  refundReversedRetainedFee,
} from '@/modules/payment/infrastructure/prepayment-repository';
import { prisma, withSerializableRetry } from '@/shared/database/prisma';
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '@/shared/errors';
import { formatInrFromPaise } from '@/shared/utils/format';

type Tx = Prisma.TransactionClient;

const LOAD_INCLUDE = {
  ...BOOKING_INCLUDE,
  prepayment: true,
  trip: { select: { id: true, status: true, arrivedAt: true } },
  noShowReport: { select: { id: true } },
} satisfies Prisma.BookingInclude;

type LoadedBooking = Prisma.BookingGetPayload<{ include: typeof LOAD_INCLUDE }>;

const PRE_START_TRIP_STATUSES = [
  'ACCEPTED_PENDING_START',
  'DRIVER_EN_ROUTE',
  'DRIVER_ARRIVED',
] as const;

const serializable = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable } as const;

function capturedAmount(b: LoadedBooking): number | null {
  return b.prepayment?.status === 'CAPTURED' ? b.prepayment.amountPaise : null;
}

async function loadBooking(tx: Tx | typeof prisma, bookingId: string): Promise<LoadedBooking> {
  const row = await tx.booking.findUnique({ where: { id: bookingId }, include: LOAD_INCLUDE });
  if (!row) throw new NotFoundError('Booking not found');
  return row;
}

async function readCommission(tx: Tx) {
  const rows = await tx.systemSetting.findMany({
    where: { key: { in: [COMMISSION_DEMO_KEY, COMMISSION_COMMERCIAL_KEY] } },
    select: { key: true, valueJson: true },
  });
  const by = new Map(rows.map((r) => [r.key, r.valueJson]));
  return resolveCommissionSnapshot(by.get(COMMISSION_DEMO_KEY), by.get(COMMISSION_COMMERCIAL_KEY));
}

interface CloseParams {
  booking: LoadedBooking;
  now: Date;
  endReason: BookingEndReason;
  cancelledByRole: UserRole;
  actorUserId: string | null;
  reason: string | null;
  correlationId: string;
  feeKind: CancellationFeeKind | null;
  /** Fee to retain from a CAPTURED prepayment (ignored for cash / unpaid bookings). */
  feePaise: number;
  /** Driver strike +1. */
  strike: boolean;
  refundReason: string;
}

interface CloseResult {
  dto: BookingDto;
  /** A prepayment was moved to REFUND_PENDING: call refundPrepaymentForBooking after commit. */
  refundDue: boolean;
  feePaise: number;
  refundPaise: number;
  driverNetPaise: number;
}

/**
 * Closes a booking inside the caller's transaction: status/endReason, prepayment fee-and-refund bookkeeping,
 * the driver's fee row (with commission snapshot), the strike, and the trip (deleted, with its live
 * location, so it can never be started). The provider call happens AFTER commit (refundDue).
 */
async function closeBookingInTx(tx: Tx, a: CloseParams): Promise<CloseResult> {
  const b = a.booking;
  const prepaid = b.prepayment?.status === 'CAPTURED' ? b.prepayment : null;
  const feePaise = prepaid ? Math.min(Math.max(a.feePaise, 0), prepaid.amountPaise) : 0;
  const refundPaise = prepaid ? prepaid.amountPaise - feePaise : 0;

  if (prepaid) {
    const claimed = await tx.bookingPrepayment.updateMany({
      where: { id: prepaid.id, status: 'CAPTURED' },
      data: {
        status: 'REFUND_PENDING',
        refundReason: a.refundReason,
        retainedFeePaise: feePaise,
        refundAmountPaise: refundPaise,
      },
    });
    if (claimed.count !== 1) throw new ConflictError('The payment for this booking changed; retry');
  }

  let driverNetPaise = 0;
  if (feePaise > 0 && a.feeKind) {
    const commission = await readCommission(tx);
    const split = splitFee(feePaise, commission.bps);
    driverNetPaise = split.driverNetPaise;
    await tx.bookingCancellationFee.create({
      data: {
        bookingId: b.id,
        driverProfileId: b.driverProfileId,
        kind: a.feeKind,
        feePaise,
        commissionBpsSnapshot: commission.bps,
        commissionPaise: split.commissionPaise,
        driverNetPaise: split.driverNetPaise,
        isDemoDerived: commission.isDemoDerived,
      },
    });
  }

  if (a.strike) {
    await tx.driverProfile.update({
      where: { id: b.driverProfileId },
      data: { noShowStrikes: { increment: 1 } },
    });
  }

  // The trip can no longer be started or tracked: drop the live location and the pre-start trip
  await tx.tripLiveLocation.deleteMany({ where: { trip: { bookingId: b.id } } });
  await tx.trip.deleteMany({
    where: { bookingId: b.id, status: { in: [...PRE_START_TRIP_STATUSES] } },
  });

  const updated = await tx.booking.update({
    where: { id: b.id },
    data: {
      status: 'CANCELLED',
      endReason: a.endReason,
      cancellationFeePaise: feePaise,
      cancellationReason: a.reason,
      cancelledByRole: a.cancelledByRole,
      cancelledAt: a.now,
      auditEvents: {
        create: {
          actorUserId: a.actorUserId,
          fromStatus: b.status,
          toStatus: 'CANCELLED',
          reason: a.reason ?? a.endReason,
          correlationId: a.correlationId,
        },
      },
    },
    include: BOOKING_INCLUDE,
  });
  return {
    dto: mapBookingToDto(updated),
    refundDue: Boolean(prepaid),
    feePaise,
    refundPaise,
    driverNetPaise,
  };
}

function notAllowedMessage(code: CancelEvaluation['reasonCode']): string {
  switch (code) {
    case 'TRIP_STARTED':
      return 'A trip that has started cannot be cancelled';
    case 'AFTER_START':
      return 'Cannot cancel an accepted booking after its scheduled start time';
    default:
      return 'This booking can no longer be cancelled';
  }
}

export interface CancelPreviewDto {
  feePaise: number;
  refundPaise: number;
  free: boolean;
  reasonCode: CancelEvaluation['reasonCode'];
  allowed: boolean;
  /** Policy numbers used for this answer (so the UI can state the rule). */
  freeCancelHours: number;
  feePercent: number;
}

/** Exactly what cancelling right now would cost the customer. */
export async function previewCustomerCancel(
  customerUserId: string,
  bookingId: string,
  now: Date = new Date()
): Promise<CancelPreviewDto> {
  const [booking, settings] = await Promise.all([
    loadBooking(prisma, bookingId),
    getBookingPolicySettings(),
  ]);
  if (booking.customerUserId !== customerUserId) {
    throw new ForbiddenError('You do not have access to this booking');
  }
  const ev = evaluateCustomerCancel({
    status: booking.status,
    tripStatus: booking.trip?.status ?? null,
    prepaidPaise: capturedAmount(booking),
    scheduledStartAt: booking.scheduledStartAt,
    now,
    settings,
  });
  return {
    feePaise: ev.feePaise,
    refundPaise: ev.refundPaise,
    free: ev.free,
    reasonCode: ev.reasonCode,
    allowed: ev.allowed,
    freeCancelHours: settings.freeCancelHoursBeforeStart,
    feePercent: settings.lateCancelFeePercent,
  };
}

export async function customerCancelBooking(
  customerUserId: string,
  bookingId: string,
  reason: string | undefined,
  correlationId: string,
  now: Date = new Date()
): Promise<BookingDto> {
  const settings = await getBookingPolicySettings();
  const { result, driverUserId, wasAwaitingPayment } = await withSerializableRetry(() =>
    prisma.$transaction(async (tx) => {
      const booking = await loadBooking(tx, bookingId);
      if (booking.customerUserId !== customerUserId) {
        throw new ForbiddenError('You cannot cancel another customer booking');
      }
      const ev = evaluateCustomerCancel({
        status: booking.status,
        tripStatus: booking.trip?.status ?? null,
        prepaidPaise: capturedAmount(booking),
        scheduledStartAt: booking.scheduledStartAt,
        now,
        settings,
      });
      if (!ev.allowed) {
        throw new AppError('CONFLICT', notAllowedMessage(ev.reasonCode), 409, {
          reasonCode: ev.reasonCode,
        });
      }
      const result = await closeBookingInTx(tx, {
        booking,
        now,
        endReason: ev.late ? 'CUSTOMER_LATE_CANCELLED' : 'CUSTOMER_CANCELLED',
        cancelledByRole: 'CUSTOMER',
        actorUserId: customerUserId,
        reason: reason ?? null,
        correlationId,
        feeKind: ev.feePaise > 0 ? 'LATE_CANCEL' : null,
        feePaise: ev.feePaise,
        strike: false,
        refundReason: 'Cancelled by customer',
      });
      return {
        result,
        driverUserId: booking.driverProfile.userId,
        wasAwaitingPayment: booking.prepayRequired && !booking.prepayment,
      };
    }, serializable)
  );

  if (result.refundDue) await refundPrepaymentForBooking(bookingId, 'Cancelled by customer');

  // The driver never saw an unpaid prepaid request, so there is nothing to tell them
  if (result.dto.prepay === 'AWAITING_PAYMENT' || wasAwaitingPayment) return result.dto;

  if (result.feePaise > 0) {
    await dispatchNotification({
      recipientUserId: driverUserId,
      category: 'BOOKING',
      eventKey: 'booking.cancelled',
      idempotencyKey: `booking.cancelled:${bookingId}`,
      titleKey: 'notifications.events.bpLateCancelDriverTitle',
      bodyKey: 'notifications.events.bpLateCancelDriverBody',
      params: {
        bookingRef: result.dto.bookingRef,
        amount: formatInrFromPaise(result.driverNetPaise),
      },
      actionUrl: '/driver',
    });
  } else {
    await dispatchNotification({
      recipientUserId: driverUserId,
      category: 'BOOKING',
      eventKey: 'booking.cancelled',
      idempotencyKey: `booking.cancelled:${bookingId}`,
      titleKey: 'notifications.events.bookingCancelledTitle',
      bodyKey: 'notifications.events.bookingCancelledBody',
      params: { bookingRef: result.dto.bookingRef },
      actionUrl: '/driver',
    });
  }
  return result.dto;
}

/**
 * The assigned driver cancels an ACCEPTED booking: always a full refund; a strike when it is inside the free
 * window (within freeHours of the start, or later).
 */
export async function driverCancelBooking(
  driverUserId: string,
  bookingId: string,
  reason: string | undefined,
  correlationId: string,
  now: Date = new Date()
): Promise<BookingDto> {
  const settings = await getBookingPolicySettings();
  const { result, customerUserId } = await withSerializableRetry(() =>
    prisma.$transaction(async (tx) => {
      const booking = await loadBooking(tx, bookingId);
      if (booking.driverProfile.userId !== driverUserId) {
        throw new ForbiddenError('You cannot cancel a booking assigned to another driver');
      }
      if (booking.status !== 'ACCEPTED') {
        throw new ConflictError(
          booking.status === 'REQUESTED'
            ? 'Decline the request instead of cancelling it'
            : 'This booking can no longer be cancelled'
        );
      }
      if (
        booking.trip?.status === 'TRIP_IN_PROGRESS' ||
        booking.trip?.status === 'TRIP_COMPLETED'
      ) {
        throw new ConflictError('A trip that has started cannot be cancelled');
      }
      const result = await closeBookingInTx(tx, {
        booking,
        now,
        endReason: 'DRIVER_CANCELLED',
        cancelledByRole: 'DRIVER',
        actorUserId: driverUserId,
        reason: reason ?? null,
        correlationId,
        feeKind: null,
        feePaise: 0,
        strike: driverCancelEarnsStrike(
          booking.scheduledStartAt,
          now,
          settings.freeCancelHoursBeforeStart
        ),
        refundReason: 'Cancelled by driver',
      });
      return { result, customerUserId: booking.customerUserId };
    }, serializable)
  );

  if (result.refundDue) await refundPrepaymentForBooking(bookingId, 'Cancelled by driver');
  await dispatchNotification({
    recipientUserId: customerUserId,
    category: 'BOOKING',
    eventKey: 'booking.driver_cancelled',
    idempotencyKey: `booking.driver_cancelled:${bookingId}`,
    titleKey: 'notifications.events.bpDriverCancelledTitle',
    bodyKey: 'notifications.events.bpDriverCancelledBody',
    params: { bookingRef: result.dto.bookingRef },
    actionUrl: '/customer/bookings',
  });
  return result.dto;
}

export interface DriverCancelPreviewDto {
  allowed: boolean;
  /** Cancelling now earns a no-show style strike. */
  strike: boolean;
  freeCancelHours: number;
}

export async function previewDriverCancel(
  driverUserId: string,
  bookingId: string,
  now: Date = new Date()
): Promise<DriverCancelPreviewDto> {
  const [booking, settings] = await Promise.all([
    loadBooking(prisma, bookingId),
    getBookingPolicySettings(),
  ]);
  if (booking.driverProfile.userId !== driverUserId) {
    throw new ForbiddenError('You do not have access to this booking');
  }
  const started =
    booking.trip?.status === 'TRIP_IN_PROGRESS' || booking.trip?.status === 'TRIP_COMPLETED';
  return {
    allowed: booking.status === 'ACCEPTED' && !started,
    strike: driverCancelEarnsStrike(
      booking.scheduledStartAt,
      now,
      settings.freeCancelHoursBeforeStart
    ),
    freeCancelHours: settings.freeCancelHoursBeforeStart,
  };
}

// ---------------------------------------------------------------------------------------------------------
// No-show
// ---------------------------------------------------------------------------------------------------------

export type NoShowReporter = 'DRIVER' | 'CUSTOMER';

export interface NoShowStatusDto {
  reporter: NoShowReporter;
  allowed: boolean;
  reasonCode: NoShowReasonCode;
  availableAtISO: string | null;
  remainingMinutes: number;
  waitMinutes: number;
  /** What the report will cost the customer (driver reports) in paise; 0 for cash / unpaid bookings. */
  feePaise: number;
  feePercent: number;
  refundPaise: number;
}

function reporterOf(b: LoadedBooking, userId: string): NoShowReporter {
  if (b.customerUserId === userId) return 'CUSTOMER';
  if (b.driverProfile.userId === userId) return 'DRIVER';
  throw new ForbiddenError('You do not have access to this booking');
}

function evaluateNoShow(
  b: LoadedBooking,
  reporter: NoShowReporter,
  now: Date,
  waitMinutes: number
): NoShowEligibility {
  if (b.noShowReport) {
    return {
      allowed: false,
      reasonCode: 'ALREADY_REPORTED',
      availableAt: null,
      remainingMinutes: 0,
    };
  }
  return reporter === 'DRIVER'
    ? evaluateCustomerNoShowReport({
        bookingStatus: b.status,
        tripStatus: b.trip?.status ?? null,
        arrivedAt: b.trip?.arrivedAt ?? null,
        now,
        waitMinutes,
      })
    : evaluateDriverNoShowReport({
        bookingStatus: b.status,
        tripStatus: b.trip?.status ?? null,
        scheduledStartAt: b.scheduledStartAt,
        now,
        waitMinutes,
      });
}

export async function getNoShowStatus(
  userId: string,
  bookingId: string,
  now: Date = new Date()
): Promise<NoShowStatusDto> {
  const [booking, settings] = await Promise.all([
    loadBooking(prisma, bookingId),
    getBookingPolicySettings(),
  ]);
  const reporter = reporterOf(booking, userId);
  const ev = evaluateNoShow(booking, reporter, now, settings.noShowWaitMinutes);
  const prepaid = capturedAmount(booking);
  const feePaise =
    reporter === 'DRIVER' && prepaid !== null
      ? computeFeePaise(prepaid, settings.lateCancelFeePercent)
      : 0;
  return {
    reporter,
    allowed: ev.allowed,
    reasonCode: ev.reasonCode,
    availableAtISO: ev.availableAt ? ev.availableAt.toISOString() : null,
    remainingMinutes: ev.remainingMinutes,
    waitMinutes: settings.noShowWaitMinutes,
    feePaise,
    feePercent: settings.lateCancelFeePercent,
    refundPaise: prepaid === null ? 0 : prepaid - feePaise,
  };
}

function noShowConflict(ev: NoShowEligibility): AppError {
  const message =
    ev.reasonCode === 'WAIT_NOT_ELAPSED'
      ? `You can report a no-show in ${ev.remainingMinutes} minute${ev.remainingMinutes === 1 ? '' : 's'}`
      : ev.reasonCode === 'ALREADY_REPORTED'
        ? 'A no-show has already been reported for this booking'
        : 'A no-show cannot be reported for this booking right now';
  return new AppError('CONFLICT', message, 409, {
    reasonCode: ev.reasonCode,
    remainingMinutes: ev.remainingMinutes,
    availableAtISO: ev.availableAt ? ev.availableAt.toISOString() : null,
  });
}

export interface NoShowOutcomeDto {
  booking: BookingDto;
  reporter: NoShowReporter;
  party: 'CUSTOMER' | 'DRIVER';
  feePaise: number;
  refundPaise: number;
}

/**
 * Applies a no-show report atomically (one per booking: unique bookingId + serializable transaction, so a
 * concurrent double submit yields one winner and a 409 for the other).
 */
export async function reportNoShow(
  userId: string,
  bookingId: string,
  note: string | undefined,
  correlationId: string,
  now: Date = new Date()
): Promise<NoShowOutcomeDto> {
  const settings = await getBookingPolicySettings();
  let outcome;
  try {
    outcome = await withSerializableRetry(() =>
      prisma.$transaction(async (tx) => {
        const booking = await loadBooking(tx, bookingId);
        const reporter = reporterOf(booking, userId);
        const ev = evaluateNoShow(booking, reporter, now, settings.noShowWaitMinutes);
        if (!ev.allowed) throw noShowConflict(ev);

        const party = reporter === 'DRIVER' ? 'CUSTOMER' : 'DRIVER';
        await tx.bookingNoShowReport.create({
          data: {
            bookingId,
            party,
            reportedByUserId: userId,
            reportedByRole: reporter,
            note: note ?? null,
          },
        });
        const prepaid = capturedAmount(booking);
        const feePaise =
          party === 'CUSTOMER' && prepaid !== null
            ? computeFeePaise(prepaid, settings.lateCancelFeePercent)
            : 0;
        const result = await closeBookingInTx(tx, {
          booking,
          now,
          endReason: party === 'CUSTOMER' ? 'CUSTOMER_NO_SHOW' : 'DRIVER_NO_SHOW',
          cancelledByRole: reporter,
          actorUserId: userId,
          reason: note ?? (party === 'CUSTOMER' ? 'Customer no-show' : 'Driver no-show'),
          correlationId,
          feeKind: party === 'CUSTOMER' && feePaise > 0 ? 'CUSTOMER_NO_SHOW' : null,
          feePaise,
          strike: party === 'DRIVER',
          refundReason: party === 'CUSTOMER' ? 'Customer no-show' : 'Driver no-show',
        });
        return {
          result,
          reporter,
          party: party as 'CUSTOMER' | 'DRIVER',
          customerUserId: booking.customerUserId,
          driverUserId: booking.driverProfile.userId,
        };
      }, serializable)
    );
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new AppError('CONFLICT', 'A no-show has already been reported for this booking', 409, {
        reasonCode: 'ALREADY_REPORTED',
      });
    }
    throw err;
  }

  const { result, party } = outcome;
  if (result.refundDue) {
    await refundPrepaymentForBooking(
      bookingId,
      party === 'CUSTOMER' ? 'Customer no-show' : 'Driver no-show'
    );
  }

  if (party === 'CUSTOMER') {
    await dispatchNotification({
      recipientUserId: outcome.customerUserId,
      category: 'BOOKING',
      eventKey: 'booking.no_show_customer',
      idempotencyKey: `booking.no_show:${bookingId}`,
      titleKey: 'notifications.events.bpNoShowCustomerTitle',
      bodyKey:
        result.feePaise > 0
          ? 'notifications.events.bpNoShowCustomerFeeBody'
          : 'notifications.events.bpNoShowCustomerBody',
      params: {
        bookingRef: result.dto.bookingRef,
        amount: formatInrFromPaise(result.feePaise),
      },
      actionUrl: '/customer/bookings',
    });
  } else {
    await dispatchNotification({
      recipientUserId: outcome.driverUserId,
      category: 'BOOKING',
      eventKey: 'booking.no_show_driver',
      idempotencyKey: `booking.no_show:${bookingId}`,
      titleKey: 'notifications.events.bpNoShowDriverTitle',
      bodyKey: 'notifications.events.bpNoShowDriverBody',
      params: { bookingRef: result.dto.bookingRef },
      actionUrl: '/driver',
    });
  }

  return {
    booking: result.dto,
    reporter: outcome.reporter,
    party,
    feePaise: result.feePaise,
    refundPaise: result.refundPaise,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Admin: reverse a no-show report
// ---------------------------------------------------------------------------------------------------------

export interface ReverseNoShowResultDto {
  bookingId: string;
  alreadyReversed: boolean;
  /** NONE = no fee had been retained; REFUNDED = fee sent back; PENDING = refund will be retried. */
  feeRefund: 'NONE' | 'REFUNDED' | 'PENDING';
  strikeDecremented: boolean;
}

export async function reverseNoShowReport(
  adminUserId: string,
  bookingId: string,
  reason: string
): Promise<ReverseNoShowResultDto> {
  let outcome: { alreadyReversed: boolean; strikeDecremented: boolean };
  try {
    outcome = await withSerializableRetry(() =>
      prisma.$transaction(async (tx) => {
        const report = await tx.bookingNoShowReport.findUnique({
          where: { bookingId },
          include: { booking: { select: { id: true, driverProfileId: true, bookingRef: true } } },
        });
        if (!report) throw new NotFoundError('No no-show report exists for this booking');
        const fee = await tx.bookingCancellationFee.findUnique({ where: { bookingId } });
        if (report.status === 'REVERSED') {
          return { alreadyReversed: true, strikeDecremented: false };
        }
        if (fee && (fee.payoutId !== null || fee.status === 'SETTLED')) {
          throw new AppError(
            'CONFLICT',
            'The fee has already been included in a driver payout, so it cannot be reversed automatically. Handle it manually (refund the customer and adjust the driver payout).',
            409,
            { reasonCode: 'FEE_ALREADY_SETTLED', payoutId: fee.payoutId }
          );
        }

        const claimed = await tx.bookingNoShowReport.updateMany({
          where: { id: report.id, status: 'APPLIED' },
          data: {
            status: 'REVERSED',
            reversedByAdminId: adminUserId,
            reversedAt: new Date(),
            reversalReason: reason,
          },
        });
        if (claimed.count !== 1) throw new ConflictError('The report was changed; retry');

        if (fee && fee.status === 'PENDING_SETTLEMENT') {
          const feeClaim = await tx.bookingCancellationFee.updateMany({
            where: { id: fee.id, status: 'PENDING_SETTLEMENT', payoutId: null },
            data: { status: 'REVERSED' },
          });
          if (feeClaim.count !== 1) {
            throw new AppError(
              'CONFLICT',
              'The fee was just included in a payout; handle it manually.',
              409,
              { reasonCode: 'FEE_ALREADY_SETTLED' }
            );
          }
          const pending = await tx.bookingPrepayment.findUnique({ where: { bookingId } });
          if (pending?.status === 'REFUND_PENDING') {
            await tx.bookingPrepayment.update({
              where: { id: pending.id },
              data: { retainedFeePaise: 0, refundAmountPaise: pending.amountPaise },
            });
          }
          await tx.booking.update({ where: { id: bookingId }, data: { cancellationFeePaise: 0 } });
        }

        let strikeDecremented = false;
        if (report.party === 'DRIVER') {
          const dec = await tx.driverProfile.updateMany({
            where: { id: report.booking.driverProfileId, noShowStrikes: { gt: 0 } },
            data: { noShowStrikes: { decrement: 1 } },
          });
          strikeDecremented = dec.count === 1;
        }

        await tx.adminAuditLog.create({
          data: {
            adminUserId,
            action: 'BOOKING_NO_SHOW_REVERSED',
            targetType: 'BookingNoShowReport',
            targetId: report.id,
            metadataJson: {
              bookingId,
              bookingRef: report.booking.bookingRef,
              party: report.party,
              reason,
              feePaise: fee?.feePaise ?? 0,
              strikeDecremented,
            },
          },
        });
        return { alreadyReversed: false, strikeDecremented };
      }, serializable)
    );
  } catch (err) {
    if (err instanceof AppError && err.details?.['reasonCode'] === 'FEE_ALREADY_SETTLED') {
      await prisma.adminAuditLog
        .create({
          data: {
            adminUserId,
            action: 'BOOKING_NO_SHOW_REVERSAL_BLOCKED',
            targetType: 'Booking',
            targetId: bookingId,
            metadataJson: { reason, blockedBy: 'FEE_ALREADY_SETTLED' },
          },
        })
        .catch(() => undefined);
    }
    throw err;
  }

  // Money goes back only after the decision is committed; safe to repeat (alreadyReversed resumes a pending refund)
  const refund = await refundReversedRetainedFee(bookingId);
  if (!outcome.alreadyReversed) {
    const b = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        bookingRef: true,
        customerUserId: true,
        driverProfile: { select: { userId: true } },
      },
    });
    if (b) {
      for (const recipientUserId of [b.customerUserId, b.driverProfile.userId]) {
        await dispatchNotification({
          recipientUserId,
          category: 'BOOKING',
          eventKey: 'booking.no_show_reversed',
          idempotencyKey: `booking.no_show_reversed:${bookingId}:${recipientUserId}`,
          titleKey: 'notifications.events.bpNoShowReversedTitle',
          bodyKey: 'notifications.events.bpNoShowReversedBody',
          params: { bookingRef: b.bookingRef },
          actionUrl: recipientUserId === b.customerUserId ? '/customer/bookings' : '/driver',
        });
      }
    }
  }
  return {
    bookingId,
    alreadyReversed: outcome.alreadyReversed,
    feeRefund: refund === 'NONE' ? 'NONE' : refund === 'REFUNDED' ? 'REFUNDED' : 'PENDING',
    strikeDecremented: outcome.strikeDecremented,
  };
}
