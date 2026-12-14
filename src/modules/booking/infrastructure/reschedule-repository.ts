import { Prisma, type RescheduleStatus } from '@/generated/prisma/client';
import { isBookingExclusionError } from '@/modules/booking/domain/booking-rules';
import {
  RESCHEDULE_MAX_APPROVED,
  RESCHEDULE_MIN_LEAD_MS,
  assertRescheduleAllowed,
  computeNewEnd,
  findRescheduleViolation,
  isRescheduleExpired,
  isReschedulableBookingStatus,
  type RescheduleCheckInput,
  type RescheduleDto,
  type RescheduleViolation,
} from '@/modules/booking/domain/reschedule-rules';
import type {
  CreateRescheduleInput,
  RespondRescheduleInput,
} from '@/modules/booking/validation/reschedule-schema';
import { dispatchNotification } from '@/modules/notifications';
import { prisma, withSerializableRetry } from '@/shared/database/prisma';
import { ConflictError, NotFoundError } from '@/shared/errors';

type Db = Prisma.TransactionClient;

const SERIALIZABLE = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable } as const;
const ACTIVE_BOOKING_STATUSES = ['REQUESTED', 'ACCEPTED'] as const;
const PENDING_INDEX = 'BookingRescheduleRequest_one_pending_per_booking';

function mapRequest(row: {
  id: string;
  bookingId: string;
  status: RescheduleStatus;
  oldStartAt: Date;
  oldEndAt: Date;
  newStartAt: Date;
  newEndAt: Date;
  reason: string | null;
  responseNote: string | null;
  respondedAt: Date | null;
  createdAt: Date;
}): RescheduleDto {
  return {
    id: row.id,
    bookingId: row.bookingId,
    status: row.status,
    oldStartAt: row.oldStartAt.toISOString(),
    oldEndAt: row.oldEndAt.toISOString(),
    newStartAt: row.newStartAt.toISOString(),
    newEndAt: row.newEndAt.toISOString(),
    reason: row.reason,
    responseNote: row.responseNote,
    respondedAt: row.respondedAt ? row.respondedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function isPendingUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { code?: unknown; message?: unknown; cause?: unknown };
  if (rec.code === 'P2002' || rec.code === '23505') return true;
  const msg = typeof rec.message === 'string' ? rec.message : '';
  if (msg.includes(PENDING_INDEX) || msg.includes('23505')) return true;
  return rec.cause ? isPendingUniqueViolation(rec.cause) : false;
}

function formatWhen(date: Date): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(date);
}

interface BookingForCheck {
  id: string;
  driverProfileId: string;
  status: RescheduleCheckInput['bookingStatus'];
  scheduledStartAt: Date;
  durationHours: number;
  trip: { status: NonNullable<RescheduleCheckInput['tripStatus']> } | null;
}

async function buildCheckInput(
  db: Db,
  booking: BookingForCheck,
  newStartAt: Date,
  now: Date
): Promise<RescheduleCheckInput> {
  const newEndAt = computeNewEnd(
    Number.isNaN(newStartAt.getTime()) ? now : newStartAt,
    booking.durationHours
  );
  const [approvedCount, windows, others] = await Promise.all([
    db.bookingRescheduleRequest.count({ where: { bookingId: booking.id, status: 'APPROVED' } }),
    db.driverAvailability.findMany({
      where: {
        driverProfileId: booking.driverProfileId,
        startAt: { lt: newEndAt },
        endAt: { gt: newStartAt },
      },
      select: { startAt: true, endAt: true, status: true },
    }),
    db.booking.findMany({
      where: {
        driverProfileId: booking.driverProfileId,
        id: { not: booking.id },
        status: { in: [...ACTIVE_BOOKING_STATUSES] },
        scheduledStartAt: { lt: newEndAt },
        scheduledEndAt: { gt: newStartAt },
      },
      select: { scheduledStartAt: true, scheduledEndAt: true },
    }),
  ]);
  return {
    bookingStatus: booking.status,
    tripStatus: booking.trip?.status ?? null,
    currentStartAt: booking.scheduledStartAt,
    durationHours: booking.durationHours,
    approvedCount,
    newStartAt,
    now,
    windows,
    otherBookings: others.map((b) => ({ startAt: b.scheduledStartAt, endAt: b.scheduledEndAt })),
  };
}

const BOOKING_FOR_CHECK = {
  id: true,
  bookingRef: true,
  customerUserId: true,
  driverProfileId: true,
  status: true,
  scheduledStartAt: true,
  scheduledEndAt: true,
  durationHours: true,
  prepayRequired: true,
  prepayment: { select: { status: true } },
  trip: { select: { status: true } },
  driverProfile: { select: { userId: true } },
} as const;

/** Marks pending requests whose proposed start has passed as EXPIRED (lazy expiry). */
async function expireStale(db: Db, where: Prisma.BookingRescheduleRequestWhereInput) {
  await db.bookingRescheduleRequest.updateMany({
    where: { ...where, status: 'PENDING', newStartAt: { lte: new Date() } },
    data: { status: 'EXPIRED', respondedAt: new Date() },
  });
}

// ── Customer side ───────────────────────────────────────────────────────────────────────────────

export interface RescheduleStateDto {
  booking: {
    id: string;
    bookingRef: string;
    status: string;
    scheduledStartAt: string;
    scheduledEndAt: string;
    durationHours: number;
  };
  mode: 'IMMEDIATE' | 'APPROVAL' | null;
  canRequest: boolean;
  blockedReason: string | null;
  approvedCount: number;
  maxApproved: number;
  minStartAt: string;
  pending: RescheduleDto | null;
  last: RescheduleDto | null;
}

export async function getRescheduleStateRepo(
  customerUserId: string,
  bookingId: string
): Promise<RescheduleStateDto> {
  const booking = await prisma.booking.findFirst({
    where: { id: bookingId, customerUserId },
    select: BOOKING_FOR_CHECK,
  });
  if (!booking) throw new NotFoundError('Booking not found');
  await expireStale(prisma, { bookingId });

  const [pendingRow, lastRow, approvedCount] = await Promise.all([
    prisma.bookingRescheduleRequest.findFirst({ where: { bookingId, status: 'PENDING' } }),
    prisma.bookingRescheduleRequest.findFirst({
      where: { bookingId, status: { not: 'PENDING' } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.bookingRescheduleRequest.count({ where: { bookingId, status: 'APPROVED' } }),
  ]);

  let blockedReason: string | null = null;
  if (!isReschedulableBookingStatus(booking.status)) blockedReason = 'BOOKING_NOT_RESCHEDULABLE';
  else if (booking.trip && booking.trip.status !== 'ACCEPTED_PENDING_START')
    blockedReason = 'TRIP_STARTED';
  else if (approvedCount >= RESCHEDULE_MAX_APPROVED) blockedReason = 'MAX_RESCHEDULES';
  else if (pendingRow) blockedReason = 'PENDING_EXISTS';

  return {
    booking: {
      id: booking.id,
      bookingRef: booking.bookingRef,
      status: booking.status,
      scheduledStartAt: booking.scheduledStartAt.toISOString(),
      scheduledEndAt: booking.scheduledEndAt.toISOString(),
      durationHours: booking.durationHours,
    },
    mode: blockedReason ? null : booking.status === 'REQUESTED' ? 'IMMEDIATE' : 'APPROVAL',
    canRequest: blockedReason === null,
    blockedReason,
    approvedCount,
    maxApproved: RESCHEDULE_MAX_APPROVED,
    minStartAt: new Date(Date.now() + RESCHEDULE_MIN_LEAD_MS).toISOString(),
    pending: pendingRow ? mapRequest(pendingRow) : null,
    last: lastRow ? mapRequest(lastRow) : null,
  };
}

export async function createRescheduleRepo(
  customerUserId: string,
  bookingId: string,
  input: CreateRescheduleInput,
  correlationId: string
): Promise<{ request: RescheduleDto; applied: boolean }> {
  const newStartAt = new Date(input.newStartAt);

  try {
    const result = await withSerializableRetry(() =>
      prisma.$transaction(async (tx) => {
        const booking = await tx.booking.findFirst({
          where: { id: bookingId, customerUserId },
          select: BOOKING_FOR_CHECK,
        });
        if (!booking) throw new NotFoundError('Booking not found');

        const now = new Date();
        await expireStale(tx, { bookingId });
        const pending = await tx.bookingRescheduleRequest.findFirst({
          where: { bookingId, status: 'PENDING' },
          select: { id: true },
        });
        if (pending) {
          throw new ConflictError('A reschedule request is already waiting for the driver');
        }

        assertRescheduleAllowed(await buildCheckInput(tx, booking, newStartAt, now));
        const newEndAt = computeNewEnd(newStartAt, booking.durationHours);
        const base = {
          bookingId,
          requestedByUserId: customerUserId,
          requestedByRole: 'CUSTOMER' as const,
          oldStartAt: booking.scheduledStartAt,
          oldEndAt: booking.scheduledEndAt,
          newStartAt,
          newEndAt,
          reason: input.reason ?? null,
        };

        if (booking.status === 'REQUESTED') {
          await tx.booking.update({
            where: { id: bookingId },
            data: {
              scheduledStartAt: newStartAt,
              scheduledEndAt: newEndAt,
              auditEvents: {
                create: {
                  actorUserId: customerUserId,
                  fromStatus: 'REQUESTED',
                  toStatus: 'REQUESTED',
                  reason: `RESCHEDULE_APPLIED: ${booking.scheduledStartAt.toISOString()} -> ${newStartAt.toISOString()}`,
                  correlationId,
                },
              },
            },
          });
          const row = await tx.bookingRescheduleRequest.create({
            data: {
              ...base,
              status: 'APPROVED',
              respondedByUserId: customerUserId,
              respondedAt: now,
            },
          });
          return { row, booking, applied: true };
        }

        const row = await tx.bookingRescheduleRequest.create({ data: { ...base } });
        await tx.bookingAuditEvent.create({
          data: {
            bookingId,
            actorUserId: customerUserId,
            fromStatus: booking.status,
            toStatus: booking.status,
            reason: `RESCHEDULE_REQUESTED: ${row.id}`,
            correlationId,
          },
        });
        return { row, booking, applied: false };
      }, SERIALIZABLE)
    );

    const { row, booking, applied } = result;
    const driverVisible = !booking.prepayRequired || booking.prepayment?.status === 'CAPTURED';
    if (driverVisible) {
      await dispatchNotification({
        recipientUserId: booking.driverProfile.userId,
        category: 'BOOKING',
        eventKey: applied ? 'booking.reschedule_applied' : 'booking.reschedule_requested',
        idempotencyKey: `${applied ? 'reschedule.applied' : 'reschedule.requested'}:${row.id}`,
        titleKey: applied
          ? 'notifications.events.rescheduleAppliedTitle'
          : 'notifications.events.rescheduleRequestedTitle',
        bodyKey: applied
          ? 'notifications.events.rescheduleAppliedBody'
          : 'notifications.events.rescheduleRequestedBody',
        params: { bookingRef: booking.bookingRef, newStart: formatWhen(newStartAt) },
        actionUrl: '/driver',
      });
    }
    return { request: mapRequest(row), applied };
  } catch (err) {
    if (isPendingUniqueViolation(err)) {
      throw new ConflictError('A reschedule request is already waiting for the driver');
    }
    if (isBookingExclusionError(err)) {
      throw new ConflictError('The driver already has another booking overlapping the new window');
    }
    throw err;
  }
}

export async function cancelPendingRescheduleRepo(
  customerUserId: string,
  bookingId: string,
  correlationId: string
): Promise<RescheduleDto> {
  const { row, booking } = await prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findFirst({
      where: { id: bookingId, customerUserId },
      select: BOOKING_FOR_CHECK,
    });
    if (!booking) throw new NotFoundError('Booking not found');
    const pending = await tx.bookingRescheduleRequest.findFirst({
      where: { bookingId, status: 'PENDING' },
    });
    if (!pending) throw new NotFoundError('There is no pending reschedule request');
    const row = await tx.bookingRescheduleRequest.update({
      where: { id: pending.id },
      data: { status: 'CANCELLED', respondedByUserId: customerUserId, respondedAt: new Date() },
    });
    await tx.bookingAuditEvent.create({
      data: {
        bookingId,
        actorUserId: customerUserId,
        fromStatus: booking.status,
        toStatus: booking.status,
        reason: `RESCHEDULE_CANCELLED: ${row.id}`,
        correlationId,
      },
    });
    return { row, booking };
  });

  await dispatchNotification({
    recipientUserId: booking.driverProfile.userId,
    category: 'BOOKING',
    eventKey: 'booking.reschedule_cancelled',
    idempotencyKey: `reschedule.cancelled:${row.id}`,
    titleKey: 'notifications.events.rescheduleCancelledTitle',
    bodyKey: 'notifications.events.rescheduleCancelledBody',
    params: { bookingRef: booking.bookingRef },
    actionUrl: '/driver',
  });
  return mapRequest(row);
}

// ── Driver side ─────────────────────────────────────────────────────────────────────────────────

export interface DriverRescheduleItemDto extends RescheduleDto {
  bookingRef: string;
  customerName: string;
  pickupAddressText: string;
  pickupCity: string;
  currentStartAt: string;
  durationHours: number;
  feasible: boolean;
  violation: { code: string; message: string } | null;
}

function violationDto(v: RescheduleViolation | null) {
  return v ? { code: v.code, message: v.message } : null;
}

const REQUEST_WITH_BOOKING = {
  booking: {
    select: {
      ...BOOKING_FOR_CHECK,
      pickupAddressText: true,
      pickupCity: true,
      customer: { select: { fullName: true } },
    },
  },
} as const;

export async function listDriverPendingReschedulesRepo(
  driverUserId: string
): Promise<DriverRescheduleItemDto[]> {
  await expireStale(prisma, { booking: { driverProfile: { userId: driverUserId } } });
  const rows = await prisma.bookingRescheduleRequest.findMany({
    where: {
      status: 'PENDING',
      booking: {
        driverProfile: { userId: driverUserId },
        OR: [
          { prepayRequired: false },
          { prepayment: { status: { in: ['CAPTURED', 'REFUND_PENDING', 'REFUNDED'] } } },
        ],
      },
    },
    include: REQUEST_WITH_BOOKING,
    orderBy: { newStartAt: 'asc' },
  });
  const now = new Date();
  const items: DriverRescheduleItemDto[] = [];
  for (const row of rows) {
    const violation = findRescheduleViolation(
      await buildCheckInput(prisma, row.booking, row.newStartAt, now)
    );
    items.push({
      ...mapRequest(row),
      bookingRef: row.booking.bookingRef,
      customerName: row.booking.customer.fullName,
      pickupAddressText: row.booking.pickupAddressText,
      pickupCity: row.booking.pickupCity,
      currentStartAt: row.booking.scheduledStartAt.toISOString(),
      durationHours: row.booking.durationHours,
      feasible: violation === null,
      violation: violationDto(violation),
    });
  }
  return items;
}

/** Runs the approval validation without writing anything (drives the live conflict warning). */
export async function checkRescheduleFeasibilityRepo(
  driverUserId: string,
  requestId: string
): Promise<{ feasible: boolean; violation: { code: string; message: string } | null }> {
  const row = await prisma.bookingRescheduleRequest.findFirst({
    where: { id: requestId, booking: { driverProfile: { userId: driverUserId } } },
    include: REQUEST_WITH_BOOKING,
  });
  if (!row) throw new NotFoundError('Reschedule request not found');
  if (row.status !== 'PENDING') {
    throw new ConflictError(`This request was already ${row.status.toLowerCase()}`);
  }
  const violation = isRescheduleExpired(row.newStartAt)
    ? ({
        code: 'TOO_SOON',
        kind: 'validation',
        message: 'The requested start time has already passed',
      } as const)
    : findRescheduleViolation(
        await buildCheckInput(prisma, row.booking, row.newStartAt, new Date())
      );
  return { feasible: violation === null, violation: violationDto(violation) };
}

type RespondOutcome =
  | {
      kind: 'done';
      row: Parameters<typeof mapRequest>[0];
      bookingRef: string;
      customerUserId: string;
    }
  | { kind: 'error'; error: Error };

export async function respondRescheduleRepo(
  driverUserId: string,
  requestId: string,
  input: RespondRescheduleInput,
  correlationId: string
): Promise<RescheduleDto> {
  let outcome: RespondOutcome;
  try {
    outcome = await withSerializableRetry(() =>
      prisma.$transaction(async (tx): Promise<RespondOutcome> => {
        const req = await tx.bookingRescheduleRequest.findFirst({
          where: { id: requestId, booking: { driverProfile: { userId: driverUserId } } },
          include: REQUEST_WITH_BOOKING,
        });
        if (!req) throw new NotFoundError('Reschedule request not found');
        if (req.status !== 'PENDING') {
          throw new ConflictError(`This request was already ${req.status.toLowerCase()}`);
        }
        const booking = req.booking;
        const now = new Date();
        const respond = { respondedByUserId: driverUserId, respondedAt: now };

        if (input.decision === 'REJECT') {
          const row = await tx.bookingRescheduleRequest.update({
            where: { id: req.id },
            data: { status: 'REJECTED', responseNote: input.note ?? null, ...respond },
          });
          await tx.bookingAuditEvent.create({
            data: {
              bookingId: booking.id,
              actorUserId: driverUserId,
              fromStatus: booking.status,
              toStatus: booking.status,
              reason: `RESCHEDULE_REJECTED: ${req.id}`,
              correlationId,
            },
          });
          return {
            kind: 'done',
            row,
            bookingRef: booking.bookingRef,
            customerUserId: booking.customerUserId,
          };
        }

        if (isRescheduleExpired(req.newStartAt, now)) {
          await tx.bookingRescheduleRequest.update({
            where: { id: req.id },
            data: { status: 'EXPIRED', respondedAt: now },
          });
          return {
            kind: 'error',
            error: new ConflictError(
              'This request has expired: the requested start time has passed'
            ),
          };
        }
        if (!isReschedulableBookingStatus(booking.status)) {
          await tx.bookingRescheduleRequest.update({
            where: { id: req.id },
            data: { status: 'CANCELLED', respondedAt: now },
          });
          return {
            kind: 'error',
            error: new ConflictError(
              `A ${booking.status.toLowerCase()} booking cannot be rescheduled`
            ),
          };
        }

        assertRescheduleAllowed(await buildCheckInput(tx, booking, req.newStartAt, now));
        await tx.booking.update({
          where: { id: booking.id },
          data: {
            scheduledStartAt: req.newStartAt,
            scheduledEndAt: req.newEndAt,
            auditEvents: {
              create: {
                actorUserId: driverUserId,
                fromStatus: booking.status,
                toStatus: booking.status,
                reason: `RESCHEDULE_APPROVED: ${booking.scheduledStartAt.toISOString()} -> ${req.newStartAt.toISOString()}`,
                correlationId,
              },
            },
          },
        });
        const row = await tx.bookingRescheduleRequest.update({
          where: { id: req.id },
          data: { status: 'APPROVED', responseNote: input.note ?? null, ...respond },
        });
        return {
          kind: 'done',
          row,
          bookingRef: booking.bookingRef,
          customerUserId: booking.customerUserId,
        };
      }, SERIALIZABLE)
    );
  } catch (err) {
    if (isBookingExclusionError(err)) {
      throw new ConflictError('The driver already has another booking overlapping the new window');
    }
    throw err;
  }

  if (outcome.kind === 'error') throw outcome.error;
  const { row, bookingRef, customerUserId } = outcome;
  const approved = row.status === 'APPROVED';
  await dispatchNotification({
    recipientUserId: customerUserId,
    category: 'BOOKING',
    eventKey: approved ? 'booking.reschedule_approved' : 'booking.reschedule_rejected',
    idempotencyKey: `${approved ? 'reschedule.approved' : 'reschedule.rejected'}:${row.id}`,
    titleKey: approved
      ? 'notifications.events.rescheduleApprovedTitle'
      : 'notifications.events.rescheduleRejectedTitle',
    bodyKey: approved
      ? 'notifications.events.rescheduleApprovedBody'
      : 'notifications.events.rescheduleRejectedBody',
    params: { bookingRef, newStart: formatWhen(row.newStartAt) },
    actionUrl: '/customer/bookings',
  });
  return mapRequest(row);
}
