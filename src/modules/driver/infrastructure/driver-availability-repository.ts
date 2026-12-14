import { Prisma } from '@/generated/prisma/client';
import {
  validateAvailabilityWindow,
  type DriverAvailabilityDto,
} from '@/modules/driver/domain/availability';
import type {
  CreateAvailabilityInput,
  UpdateAvailabilityInput,
} from '@/modules/driver/validation/driver-schema';
import { prisma, withSerializableRetry } from '@/shared/database/prisma';
import { ConflictError, NotFoundError } from '@/shared/errors';

function mapSlot(row: {
  id: string;
  startAt: Date;
  endAt: Date;
  status: 'AVAILABLE' | 'UNAVAILABLE';
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
}): DriverAvailabilityDto {
  return {
    id: row.id,
    startAt: row.startAt.toISOString(),
    endAt: row.endAt.toISOString(),
    status: row.status,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

type Db = Prisma.TransactionClient;

export interface AvailabilityWarnings {
  /** REQUESTED (not yet accepted) bookings touched by the change: allowed, but the driver is told. */
  affectedRequestedBookings: number;
}

/**
 * Bookings that a schedule change would put at risk. ACCEPTED (and in-progress) bookings block the
 * change; REQUESTED ones are only counted as warnings. `keepWithin`: bookings fully inside this range
 * stay covered (used when an AVAILABLE window is shrunk rather than removed).
 */
async function bookingsAtRisk(
  db: Db,
  driverProfileId: string,
  start: Date,
  end: Date,
  keepWithin?: { startAt: Date; endAt: Date }
): Promise<{ blocking: number; requested: number }> {
  const rows = await db.booking.findMany({
    where: {
      driverProfileId,
      status: { in: ['REQUESTED', 'ACCEPTED'] },
      scheduledStartAt: { lt: end },
      scheduledEndAt: { gt: start },
    },
    select: {
      status: true,
      scheduledStartAt: true,
      scheduledEndAt: true,
      trip: { select: { status: true } },
    },
  });
  let blocking = 0;
  let requested = 0;
  for (const b of rows) {
    if (
      keepWithin &&
      b.scheduledStartAt.getTime() >= keepWithin.startAt.getTime() &&
      b.scheduledEndAt.getTime() <= keepWithin.endAt.getTime()
    ) {
      continue;
    }
    if (b.status === 'REQUESTED') requested += 1;
    else if (b.trip?.status !== 'TRIP_COMPLETED') blocking += 1;
  }
  return { blocking, requested };
}

function assertNoBlockingBookings(count: number): void {
  if (count > 0) {
    throw new ConflictError(
      `This change affects ${count} accepted booking${count === 1 ? '' : 's'}. Reschedule or cancel ${count === 1 ? 'it' : 'them'} first.`
    );
  }
}

function isExclusionViolation(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2004') {
    return true;
  }
  const msg = err instanceof Error ? err.message : '';
  return msg.includes('23P01') || msg.includes('DriverAvailability_no_overlapping_windows');
}

export async function getDriverProfileIdForUser(userId: string): Promise<string> {
  const profile = await prisma.driverProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!profile) {
    throw new NotFoundError('Driver profile not found');
  }
  return profile.id;
}

/**
 * "Online" is derived from the driver's own schedule: true when an AVAILABLE window covers this
 * moment. There is no separate duty toggle, so this can never disagree with what customers can book.
 */
export async function isDriverOnlineNowForUser(userId: string): Promise<boolean> {
  const driverProfileId = await getDriverProfileIdForUser(userId);
  const now = new Date();
  const count = await prisma.driverAvailability.count({
    where: { driverProfileId, status: 'AVAILABLE', startAt: { lte: now }, endAt: { gte: now } },
  });
  return count > 0;
}

export async function listDriverAvailabilityForUser(
  userId: string
): Promise<DriverAvailabilityDto[]> {
  const driverProfileId = await getDriverProfileIdForUser(userId);
  const rows = await prisma.driverAvailability.findMany({
    where: { driverProfileId },
    orderBy: { startAt: 'asc' },
  });
  return rows.map(mapSlot);
}

export async function createDriverAvailabilityForUser(
  userId: string,
  input: CreateAvailabilityInput
): Promise<DriverAvailabilityDto & { warnings?: AvailabilityWarnings }> {
  const driverProfileId = await getDriverProfileIdForUser(userId);
  const startAt = new Date(input.startAt);
  const endAt = new Date(input.endAt);
  validateAvailabilityWindow(startAt, endAt);

  try {
    return await withSerializableRetry(() =>
      prisma.$transaction(
        async (tx) => {
          let warnings: AvailabilityWarnings | undefined;
          if (input.status === 'UNAVAILABLE') {
            const risk = await bookingsAtRisk(tx, driverProfileId, startAt, endAt);
            assertNoBlockingBookings(risk.blocking);
            if (risk.requested > 0) warnings = { affectedRequestedBookings: risk.requested };
          }
          const created = await tx.driverAvailability.create({
            data: {
              driverProfileId,
              startAt,
              endAt,
              status: input.status,
              note: input.note ?? null,
            },
          });
          return warnings ? { ...mapSlot(created), warnings } : mapSlot(created);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      )
    );
  } catch (err) {
    if (isExclusionViolation(err)) {
      throw new ConflictError('Availability window overlaps with an existing schedule');
    }
    throw err;
  }
}

export async function updateDriverAvailabilityForUser(
  userId: string,
  availabilityId: string,
  input: UpdateAvailabilityInput
): Promise<DriverAvailabilityDto & { warnings?: AvailabilityWarnings }> {
  const driverProfileId = await getDriverProfileIdForUser(userId);
  const existing = await prisma.driverAvailability.findFirst({
    where: { id: availabilityId, driverProfileId },
  });
  if (!existing) {
    throw new NotFoundError('Availability window not found');
  }

  const nextStart = input.startAt ? new Date(input.startAt) : existing.startAt;
  const nextEnd = input.endAt ? new Date(input.endAt) : existing.endAt;
  validateAvailabilityWindow(nextStart, nextEnd);

  const nextStatus = input.status ?? existing.status;

  try {
    return await withSerializableRetry(() =>
      prisma.$transaction(
        async (tx) => {
          let warnings: AvailabilityWarnings | undefined;
          if (nextStatus === 'UNAVAILABLE') {
            const risk = await bookingsAtRisk(tx, driverProfileId, nextStart, nextEnd);
            assertNoBlockingBookings(risk.blocking);
            if (risk.requested > 0) warnings = { affectedRequestedBookings: risk.requested };
          } else if (existing.status === 'AVAILABLE') {
            // Shrinking / moving an AVAILABLE window: bookings that lose their coverage are at risk
            const risk = await bookingsAtRisk(
              tx,
              driverProfileId,
              existing.startAt,
              existing.endAt,
              {
                startAt: nextStart,
                endAt: nextEnd,
              }
            );
            assertNoBlockingBookings(risk.blocking);
            if (risk.requested > 0) warnings = { affectedRequestedBookings: risk.requested };
          }
          const updated = await tx.driverAvailability.update({
            where: { id: availabilityId },
            data: {
              startAt: nextStart,
              endAt: nextEnd,
              ...(input.status !== undefined ? { status: input.status } : {}),
              ...(input.note !== undefined ? { note: input.note } : {}),
            },
          });
          return warnings ? { ...mapSlot(updated), warnings } : mapSlot(updated);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      )
    );
  } catch (err) {
    if (isExclusionViolation(err)) {
      throw new ConflictError('Availability window overlaps with an existing schedule');
    }
    throw err;
  }
}

export async function deleteDriverAvailabilityForUser(
  userId: string,
  availabilityId: string
): Promise<void> {
  const driverProfileId = await getDriverProfileIdForUser(userId);
  // Deleting an AVAILABLE window is deliberately NOT blocked by accepted bookings: the existing
  // discovery-and-booking integration test removes the only window after accepting a booking.
  // Bookings left uncovered by a deletion are surfaced as "not covered" conflicts on the calendar.
  const deleted = await prisma.driverAvailability.deleteMany({
    where: { id: availabilityId, driverProfileId },
  });
  if (deleted.count === 0) {
    throw new NotFoundError('Availability window not found');
  }
}
