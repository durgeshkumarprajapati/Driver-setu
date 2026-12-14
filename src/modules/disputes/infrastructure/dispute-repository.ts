import { randomBytes } from 'node:crypto';
import {
  Prisma,
  type DisputeStatus,
  type ReviewModerationStatus,
  type UserRole,
} from '@/generated/prisma/client';
import {
  assertValidDisputeTransition,
  type TripDisputeDto,
  type TripReviewDto,
} from '@/modules/disputes/domain/dispute-rules';
import type {
  AdminModerateReviewInput,
  AdminUpdateDisputeInput,
  CreateDisputeInput,
  CreateReviewInput,
} from '@/modules/disputes/validation/dispute-schema';
import { dispatchNotification } from '@/modules/notifications';
import { prisma, withSerializableRetry } from '@/shared/database/prisma';
import { ConflictError, ForbiddenError, NotFoundError } from '@/shared/errors';

function mapDispute(row: {
  id: string;
  disputeRef: string;
  tripId: string;
  bookingId: string;
  raisedByUserId: string;
  raisedByRole: UserRole;
  category:
    | 'SERVICE_QUALITY'
    | 'BILLING_ISSUE'
    | 'SAFETY_CONCERN'
    | 'DRIVER_BEHAVIOR'
    | 'CUSTOMER_BEHAVIOR'
    | 'OTHER';
  description: string;
  evidenceRef: string | null;
  status: DisputeStatus;
  assignedAdminId: string | null;
  resolutionNote: string | null;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  booking: { bookingRef: string };
  reporter: { fullName: string };
}): TripDisputeDto {
  return {
    id: row.id,
    disputeRef: row.disputeRef,
    tripId: row.tripId,
    bookingId: row.bookingId,
    bookingRef: row.booking.bookingRef,
    raisedByUserId: row.raisedByUserId,
    raisedByName: row.reporter.fullName,
    raisedByRole: row.raisedByRole,
    category: row.category,
    description: row.description,
    evidenceRef: row.evidenceRef,
    status: row.status,
    assignedAdminId: row.assignedAdminId,
    resolutionNote: row.resolutionNote,
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapReview(row: {
  id: string;
  tripId: string;
  bookingId: string;
  customerUserId: string;
  driverProfileId: string;
  rating: number;
  comment: string | null;
  moderationStatus: ReviewModerationStatus;
  moderationNote: string | null;
  moderatedAt: Date | null;
  createdAt: Date;
  booking: { bookingRef: string };
  customer: { fullName: string };
  driverProfile: { displayName: string | null; user: { fullName: string } };
}): TripReviewDto {
  return {
    id: row.id,
    tripId: row.tripId,
    bookingId: row.bookingId,
    bookingRef: row.booking.bookingRef,
    customerUserId: row.customerUserId,
    customerName: row.customer.fullName,
    driverProfileId: row.driverProfileId,
    driverName: row.driverProfile.displayName ?? row.driverProfile.user.fullName,
    rating: row.rating,
    comment: row.comment,
    moderationStatus: row.moderationStatus,
    moderationNote: row.moderationNote,
    moderatedAt: row.moderatedAt ? row.moderatedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function createTripDisputeRepo(
  userId: string,
  role: UserRole,
  input: CreateDisputeInput
): Promise<TripDisputeDto> {
  const created = await withSerializableRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const trip = await tx.trip.findUnique({
          where: { id: input.tripId },
          include: {
            booking: {
              select: {
                id: true,
                bookingRef: true,
                customerUserId: true,
                driverProfile: { select: { userId: true } },
              },
            },
          },
        });
        if (!trip) {
          throw new NotFoundError('Trip not found');
        }

        const isCustomerOwner = trip.booking.customerUserId === userId;
        const isDriverOwner = trip.booking.driverProfile.userId === userId;
        if (!isCustomerOwner && !isDriverOwner) {
          throw new ForbiddenError('You can only raise a dispute for your own trip');
        }

        const existingOpen = await tx.tripDispute.findFirst({
          where: {
            tripId: trip.id,
            raisedByUserId: userId,
            status: { in: ['OPEN', 'UNDER_REVIEW'] },
          },
        });
        if (existingOpen) {
          throw new ConflictError('An active dispute already exists for this trip');
        }

        const disputeRef = `DSP-${randomBytes(4).toString('hex').toUpperCase()}`;
        return tx.tripDispute.create({
          data: {
            disputeRef,
            tripId: trip.id,
            bookingId: trip.booking.id,
            raisedByUserId: userId,
            raisedByRole: isCustomerOwner ? 'CUSTOMER' : role,
            category: input.category,
            description: input.description,
            evidenceRef: input.evidenceRef ?? null,
          },
          include: {
            booking: { select: { bookingRef: true } },
            reporter: { select: { fullName: true } },
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    )
  );

  await dispatchNotification({
    recipientUserId: userId,
    category: 'DISPUTE',
    eventKey: 'dispute.opened',
    idempotencyKey: `dispute.opened:${created.id}`,
    titleKey: 'notifications.events.disputeOpenedTitle',
    bodyKey: 'notifications.events.disputeOpenedBody',
    params: { disputeRef: created.disputeRef, bookingRef: created.booking.bookingRef },
    actionUrl:
      created.raisedByRole === 'DRIVER'
        ? `/driver/trips/${created.tripId}`
        : `/customer/trips/${created.tripId}`,
  });

  return mapDispute(created);
}

export async function listMyDisputesRepo(userId: string): Promise<TripDisputeDto[]> {
  const rows = await prisma.tripDispute.findMany({
    where: { raisedByUserId: userId },
    orderBy: { createdAt: 'desc' },
    include: {
      booking: { select: { bookingRef: true } },
      reporter: { select: { fullName: true } },
    },
  });
  return rows.map(mapDispute);
}

export async function listAdminDisputesRepo(status?: DisputeStatus): Promise<TripDisputeDto[]> {
  const rows = await prisma.tripDispute.findMany({
    where: status ? { status } : undefined,
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    take: 100,
    include: {
      booking: { select: { bookingRef: true } },
      reporter: { select: { fullName: true } },
    },
  });
  return rows.map(mapDispute);
}

export async function updateAdminDisputeRepo(
  adminUserId: string,
  disputeId: string,
  input: AdminUpdateDisputeInput
): Promise<TripDisputeDto> {
  const updated = await withSerializableRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const existing = await tx.tripDispute.findUnique({
          where: { id: disputeId },
          include: {
            booking: { select: { bookingRef: true } },
            reporter: { select: { fullName: true } },
          },
        });
        if (!existing) {
          throw new NotFoundError('Dispute not found');
        }

        assertValidDisputeTransition(existing.status, input.status);
        const now = new Date();
        const isTerminal = input.status === 'RESOLVED' || input.status === 'DISMISSED';

        const row = await tx.tripDispute.update({
          where: { id: disputeId },
          data: {
            status: input.status,
            assignedAdminId: input.assignToSelf ? adminUserId : existing.assignedAdminId,
            resolutionNote: input.resolutionNote ?? existing.resolutionNote,
            resolvedByAdminId: isTerminal ? adminUserId : existing.resolvedByAdminId,
            resolvedAt: isTerminal ? now : existing.resolvedAt,
          },
          include: {
            booking: { select: { bookingRef: true } },
            reporter: { select: { fullName: true } },
          },
        });

        await tx.adminAuditLog.create({
          data: {
            adminUserId,
            action: `DISPUTE_${input.status}`,
            targetType: 'TripDispute',
            targetId: row.id,
            metadataJson: {
              disputeRef: row.disputeRef,
              previousStatus: existing.status,
              nextStatus: row.status,
              bookingId: row.bookingId,
            },
          },
        });

        return row;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    )
  );

  await dispatchNotification({
    recipientUserId: updated.raisedByUserId,
    category: 'DISPUTE',
    eventKey: `dispute.${updated.status.toLowerCase()}`,
    idempotencyKey: `dispute.status:${updated.id}:${updated.status}`,
    titleKey: 'notifications.events.disputeUpdatedTitle',
    bodyKey: 'notifications.events.disputeUpdatedBody',
    params: { disputeRef: updated.disputeRef, status: updated.status },
    actionUrl:
      updated.raisedByRole === 'DRIVER'
        ? `/driver/trips/${updated.tripId}`
        : `/customer/trips/${updated.tripId}`,
  });

  return mapDispute(updated);
}

export async function createTripReviewRepo(
  customerUserId: string,
  input: CreateReviewInput
): Promise<TripReviewDto> {
  try {
    const row = await withSerializableRetry(() =>
      prisma.$transaction(
        async (tx) => {
          const trip = await tx.trip.findUnique({
            where: { id: input.tripId },
            include: {
              booking: {
                select: {
                  id: true,
                  bookingRef: true,
                  customerUserId: true,
                  driverProfileId: true,
                },
              },
            },
          });
          if (!trip) {
            throw new NotFoundError('Trip not found');
          }
          if (trip.booking.customerUserId !== customerUserId) {
            throw new ForbiddenError('You can only review your own completed trips');
          }
          if (trip.status !== 'TRIP_COMPLETED') {
            throw new ConflictError('Reviews can only be submitted after trip completion');
          }

          return tx.tripReview.create({
            data: {
              tripId: trip.id,
              bookingId: trip.booking.id,
              customerUserId,
              driverProfileId: trip.booking.driverProfileId,
              rating: input.rating,
              comment: input.comment ?? null,
            },
            include: {
              booking: { select: { bookingRef: true } },
              customer: { select: { fullName: true } },
              driverProfile: {
                select: { displayName: true, user: { select: { fullName: true } } },
              },
            },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      )
    );
    return mapReview(row);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new ConflictError('A review has already been submitted for this trip');
    }
    throw err;
  }
}

export async function listAdminReviewsRepo(
  moderationStatus?: ReviewModerationStatus
): Promise<TripReviewDto[]> {
  const rows = await prisma.tripReview.findMany({
    where: moderationStatus ? { moderationStatus } : undefined,
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: {
      booking: { select: { bookingRef: true } },
      customer: { select: { fullName: true } },
      driverProfile: {
        select: { displayName: true, user: { select: { fullName: true } } },
      },
    },
  });
  return rows.map(mapReview);
}

export async function moderateTripReviewRepo(
  adminUserId: string,
  reviewId: string,
  input: AdminModerateReviewInput
): Promise<TripReviewDto> {
  const row = await withSerializableRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const existing = await tx.tripReview.findUnique({ where: { id: reviewId } });
        if (!existing) {
          throw new NotFoundError('Review not found');
        }

        const updated = await tx.tripReview.update({
          where: { id: reviewId },
          data: {
            moderationStatus: input.moderationStatus,
            moderationNote: input.moderationNote ?? existing.moderationNote,
            moderatedByAdminId: adminUserId,
            moderatedAt: new Date(),
          },
          include: {
            booking: { select: { bookingRef: true } },
            customer: { select: { fullName: true } },
            driverProfile: {
              select: { displayName: true, user: { select: { fullName: true } } },
            },
          },
        });

        await tx.adminAuditLog.create({
          data: {
            adminUserId,
            action: `REVIEW_${input.moderationStatus}`,
            targetType: 'TripReview',
            targetId: updated.id,
            metadataJson: {
              tripId: updated.tripId,
              previousStatus: existing.moderationStatus,
              nextStatus: updated.moderationStatus,
            },
          },
        });

        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    )
  );
  return mapReview(row);
}
