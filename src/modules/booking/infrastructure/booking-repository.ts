import { isServiceCity, SERVICE_AREA, SERVICE_CITY_ERROR } from '@/config/service-area';
import { Prisma, type UserRole } from '@/generated/prisma/client';
import {
  assertValidBookingTransition,
  generateBookingRef,
  isBookingExclusionError,
  validateBookingSchedule,
  type BookingDto,
} from '@/modules/booking/domain/booking-rules';
import type { CreateBookingInput } from '@/modules/booking/validation/booking-schema';
import { isDriverEligibleForDiscovery } from '@/modules/driver/domain/driver-eligibility';
import { dispatchNotification } from '@/modules/notifications';
import {
  expireUnpaidPrepaidBookings,
  refundPrepaymentForBooking,
  retryPendingPrepaymentRefunds,
} from '@/modules/payment/infrastructure/prepayment-repository';
import { expireUnansweredPaidRequests } from '@/modules/booking/infrastructure/unanswered-expiry-repository';
import { prisma, withSerializableRetry } from '@/shared/database/prisma';
import { getEnv } from '@/shared/env';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/shared/errors';

export const BOOKING_INCLUDE = {
  customer: { select: { fullName: true } },
  driverProfile: {
    select: {
      userId: true,
      displayName: true,
      user: { select: { fullName: true } },
    },
  },
  prepayment: { select: { status: true } },
} as const;

export function mapBookingToDto(row: {
  id: string;
  bookingRef: string;
  bookingType: 'HOURLY' | 'HALF_DAY' | 'FULL_DAY' | 'OUTSTATION';
  status: 'REQUESTED' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED';
  driverProfileId: string;
  pickupAddressText: string;
  pickupCity: string;
  destinationText: string | null;
  scheduledStartAt: Date;
  scheduledEndAt: Date;
  durationHours: number;
  customerNotes: string | null;
  vehicleMakeModel: string | null;
  vehicleRegistration: string | null;
  vehicleTransmission: BookingDto['vehicleTransmission'];
  preferredPaymentMethod: string | null;
  prepayRequired: boolean;
  prepayment: { status: 'CREATED' | 'CAPTURED' | 'REFUND_PENDING' | 'REFUNDED' | 'EXPIRED' } | null;
  rejectionReason: string | null;
  cancellationReason: string | null;
  cancelledByRole: UserRole | null;
  respondedAt: Date | null;
  cancelledAt: Date | null;
  isDemoData: boolean;
  createdAt: Date;
  updatedAt: Date;
  customer: { fullName: string };
  driverProfile: { displayName: string | null; user: { fullName: string } };
}): BookingDto {
  return {
    id: row.id,
    bookingRef: row.bookingRef,
    bookingType: row.bookingType,
    status: row.status,
    driverProfileId: row.driverProfileId,
    driverDisplayName: row.driverProfile.displayName ?? row.driverProfile.user.fullName,
    customerName: row.customer.fullName,
    pickupAddressText: row.pickupAddressText,
    pickupCity: row.pickupCity,
    destinationText: row.destinationText,
    scheduledStartAt: row.scheduledStartAt.toISOString(),
    scheduledEndAt: row.scheduledEndAt.toISOString(),
    durationHours: row.durationHours,
    customerNotes: row.customerNotes,
    vehicleMakeModel: row.vehicleMakeModel,
    vehicleRegistration: row.vehicleRegistration,
    vehicleTransmission: row.vehicleTransmission,
    preferredPaymentMethod:
      row.preferredPaymentMethod === 'ONLINE' || row.preferredPaymentMethod === 'CASH'
        ? row.preferredPaymentMethod
        : null,
    prepay: !row.prepayRequired
      ? 'NONE'
      : row.prepayment?.status === 'CAPTURED'
        ? 'PAID'
        : row.prepayment?.status === 'REFUND_PENDING'
          ? 'REFUNDING'
          : row.prepayment?.status === 'REFUNDED'
            ? 'REFUNDED'
            : 'AWAITING_PAYMENT',
    rejectionReason: row.rejectionReason,
    cancellationReason: row.cancellationReason,
    cancelledByRole: row.cancelledByRole,
    respondedAt: row.respondedAt ? row.respondedAt.toISOString() : null,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    isDemoData: row.isDemoData,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// Shared withSerializableRetry imported from @/shared/database/prisma

export async function createBookingRepo(
  customerUserId: string,
  input: CreateBookingInput,
  correlationId: string
): Promise<BookingDto> {
  const scheduledStartAt = new Date(input.scheduledStartAt);
  const scheduledEndAt = validateBookingSchedule(scheduledStartAt, input.durationHours);
  // Full-fare prepayment applies only when online payments are live; otherwise payment stays after the trip
  const prepayRequired =
    input.preferredPaymentMethod === 'ONLINE' && getEnv().PAYMENT_PROVIDER === 'razorpay';

  try {
    const result = await withSerializableRetry(() =>
      prisma.$transaction(
        async (tx) => {
          // 1. Idempotency check
          const existingKey = await tx.bookingIdempotencyKey.findUnique({
            where: {
              customerUserId_idempotencyKey: {
                customerUserId,
                idempotencyKey: input.idempotencyKey,
              },
            },
          });

          if (existingKey) {
            const existingBooking = await tx.booking.findUnique({
              where: { id: existingKey.bookingId },
              include: BOOKING_INCLUDE,
            });
            if (existingBooking) {
              return { dto: mapBookingToDto(existingBooking), isNew: false, driverUserId: null };
            }
          }

          // 2. Verify driver eligibility
          const driver = await tx.driverProfile.findUnique({
            where: { id: input.driverProfileId },
            include: { user: { select: { status: true } } },
          });

          if (
            !driver ||
            !isDriverEligibleForDiscovery({
              accountStatus: driver.user.status,
              onboardingStatus: driver.onboardingStatus,
              isOperationallyEligible: driver.isOperationallyEligible,
              isPublicVisible: driver.isPublicVisible,
            })
          ) {
            throw new NotFoundError('Selected driver is not eligible for booking');
          }

          // 3. Verify availability coverage & no UNAVAILABLE overlap
          const coveringSlot = await tx.driverAvailability.findFirst({
            where: {
              driverProfileId: driver.id,
              status: 'AVAILABLE',
              startAt: { lte: scheduledStartAt },
              endAt: { gte: scheduledEndAt },
            },
          });
          if (!coveringSlot) {
            throw new ConflictError('Driver has no available schedule covering this time window');
          }

          const unavailableOverlap = await tx.driverAvailability.findFirst({
            where: {
              driverProfileId: driver.id,
              status: 'UNAVAILABLE',
              startAt: { lt: scheduledEndAt },
              endAt: { gt: scheduledStartAt },
            },
          });
          if (unavailableOverlap) {
            throw new ConflictError('Driver is marked unavailable during this time window');
          }

          // 4. Resolve pickup location (owned saved location or explicit address)
          let pickupAddressText = input.pickupAddressText ?? '';
          let pickupCity = input.pickupCity ?? '';
          let pickupLocationId: string | null = null;

          if (input.pickupLocationId) {
            const savedLoc = await tx.customerSavedLocation.findFirst({
              where: {
                id: input.pickupLocationId,
                customerProfile: { userId: customerUserId },
              },
            });
            if (!savedLoc) {
              throw new NotFoundError('Saved pickup location not found');
            }
            pickupLocationId = savedLoc.id;
            pickupAddressText = [savedLoc.addressLine1, savedLoc.addressLine2, savedLoc.area]
              .filter(Boolean)
              .join(', ');
            pickupCity = savedLoc.city;
          }

          if (!pickupAddressText || !pickupCity) {
            throw new ValidationError('Pickup address and city are required');
          }
          if (!isServiceCity(pickupCity)) {
            throw new ValidationError(SERVICE_CITY_ERROR);
          }
          pickupCity = SERVICE_AREA.city;

          // 4b. Resolve the chosen vehicle: it must belong to this customer
          let vehicleSnapshot: {
            vehicleId: string;
            vehicleMakeModel: string;
            vehicleRegistration: string;
            vehicleTransmission: BookingDto['vehicleTransmission'];
          } | null = null;
          if (input.vehicleId) {
            const vehicle = await tx.customerVehicle.findFirst({
              where: { id: input.vehicleId, customerProfile: { userId: customerUserId } },
            });
            if (!vehicle) throw new NotFoundError('Selected vehicle not found');
            vehicleSnapshot = {
              vehicleId: vehicle.id,
              vehicleMakeModel: vehicle.makeModel,
              vehicleRegistration: vehicle.registrationNumber,
              vehicleTransmission: vehicle.transmission,
            };
          }

          // 5. Create Booking + Audit + Idempotency record
          const created = await tx.booking.create({
            data: {
              bookingRef: generateBookingRef(),
              customerUserId,
              driverProfileId: driver.id,
              bookingType: input.bookingType,
              status: 'REQUESTED',
              pickupLocationId,
              pickupAddressText,
              pickupCity,
              pickupLat: input.pickupLat ?? null,
              pickupLng: input.pickupLng ?? null,
              destinationText: input.destinationText ?? null,
              scheduledStartAt,
              scheduledEndAt,
              durationHours: input.durationHours,
              customerNotes: input.customerNotes ?? null,
              ...(vehicleSnapshot ?? {}),
              preferredPaymentMethod: input.preferredPaymentMethod ?? null,
              prepayRequired,
              isDemoData: driver.isDemoData,
              auditEvents: {
                create: {
                  actorUserId: customerUserId,
                  fromStatus: null,
                  toStatus: 'REQUESTED',
                  correlationId,
                },
              },
            },
            include: BOOKING_INCLUDE,
          });

          await tx.bookingIdempotencyKey.create({
            data: {
              customerUserId,
              idempotencyKey: input.idempotencyKey,
              bookingId: created.id,
            },
          });

          return { dto: mapBookingToDto(created), isNew: true, driverUserId: driver.userId };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      )
    );

    // Tell the driver about the new request. Only for a genuinely new booking (an idempotent
    // replay must not notify again); dispatchNotification never throws and is itself idempotent.
    // A prepaid booking is announced to the driver only once the payment is captured.
    if (result.isNew && result.driverUserId && !prepayRequired) {
      await dispatchNotification({
        recipientUserId: result.driverUserId,
        category: 'BOOKING',
        eventKey: 'booking.requested',
        idempotencyKey: `booking.requested:${result.dto.id}`,
        titleKey: 'notifications.events.bookingRequestedTitle',
        bodyKey: 'notifications.events.bookingRequestedBody',
        params: { bookingRef: result.dto.bookingRef, pickupCity: result.dto.pickupCity },
        actionUrl: '/driver',
      });
    }

    return result.dto;
  } catch (err) {
    if (isBookingExclusionError(err)) {
      throw new ConflictError('Driver already has an active booking overlapping this time window');
    }
    throw err;
  }
}

export async function listCustomerBookingsRepo(customerUserId: string): Promise<BookingDto[]> {
  // Housekeeping that must never block the list: expire unpaid prepaid bookings, retry stuck refunds
  await expireUnpaidPrepaidBookings(new Date(), customerUserId).catch(() => 0);
  await expireUnansweredPaidRequests(new Date(), { customerUserId }).catch(() => 0);
  await retryPendingPrepaymentRefunds(customerUserId).catch(() => undefined);
  const rows = await prisma.booking.findMany({
    where: { customerUserId },
    include: BOOKING_INCLUDE,
    orderBy: { createdAt: 'desc' },
  });
  return rows.map(mapBookingToDto);
}

export async function listDriverBookingsRepo(driverUserId: string): Promise<BookingDto[]> {
  await expireUnansweredPaidRequests(new Date(), { driverUserId }).catch(() => 0);
  const rows = await prisma.booking.findMany({
    where: {
      driverProfile: { userId: driverUserId },
      // Prepaid bookings are invisible to the driver until the customer's payment has been captured
      OR: [
        { prepayRequired: false },
        { prepayment: { status: { in: ['CAPTURED', 'REFUND_PENDING', 'REFUNDED'] } } },
      ],
    },
    include: BOOKING_INCLUDE,
    orderBy: { createdAt: 'desc' },
  });
  return rows.map(mapBookingToDto);
}

export async function getBookingByIdForActorRepo(
  bookingId: string,
  actorUserId: string
): Promise<BookingDto> {
  const row = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: BOOKING_INCLUDE,
  });
  if (!row) {
    throw new NotFoundError('Booking not found');
  }
  const isOwnerCustomer = row.customerUserId === actorUserId;
  const isAssignedDriver = row.driverProfile.userId === actorUserId;
  if (!isOwnerCustomer && !isAssignedDriver) {
    throw new ForbiddenError('You do not have access to this booking');
  }
  return mapBookingToDto(row);
}

export async function driverAcceptBookingRepo(
  driverUserId: string,
  bookingId: string,
  correlationId: string
): Promise<BookingDto> {
  return withSerializableRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const booking = await tx.booking.findUnique({
          where: { id: bookingId },
          include: BOOKING_INCLUDE,
        });
        if (!booking) {
          throw new NotFoundError('Booking not found');
        }
        if (booking.driverProfile.userId !== driverUserId) {
          throw new ForbiddenError('You cannot accept a booking assigned to another driver');
        }
        assertValidBookingTransition(booking.status, 'ACCEPTED');
        if (booking.prepayRequired && booking.prepayment?.status !== 'CAPTURED') {
          throw new ConflictError(
            'The customer has not completed the payment for this booking yet'
          );
        }

        const unavailableOverlap = await tx.driverAvailability.findFirst({
          where: {
            driverProfileId: booking.driverProfileId,
            status: 'UNAVAILABLE',
            startAt: { lt: booking.scheduledEndAt },
            endAt: { gt: booking.scheduledStartAt },
          },
        });
        if (unavailableOverlap) {
          throw new ConflictError('Cannot accept booking during an unavailable period');
        }

        const updated = await tx.booking.update({
          where: { id: booking.id },
          data: {
            status: 'ACCEPTED',
            respondedAt: new Date(),
            auditEvents: {
              create: {
                actorUserId: driverUserId,
                fromStatus: booking.status,
                toStatus: 'ACCEPTED',
                correlationId,
              },
            },
            trip: {
              create: {
                status: 'ACCEPTED_PENDING_START',
                events: {
                  create: {
                    eventType: 'TRIP_CREATED',
                    actorUserId: driverUserId,
                    outcome: 'SUCCESS',
                    correlationId,
                  },
                },
              },
            },
          },
          include: BOOKING_INCLUDE,
        });

        return { dto: mapBookingToDto(updated), customerUserId: updated.customerUserId };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    )
  ).then(async ({ dto, customerUserId }) => {
    await dispatchNotification({
      recipientUserId: customerUserId,
      category: 'BOOKING',
      eventKey: 'booking.accepted',
      idempotencyKey: `booking.accepted:${dto.id}`,
      titleKey: 'notifications.events.bookingAcceptedTitle',
      bodyKey: 'notifications.events.bookingAcceptedBody',
      params: { bookingRef: dto.bookingRef },
      actionUrl: '/customer/bookings',
    });
    return dto;
  });
}

export async function driverRejectBookingRepo(
  driverUserId: string,
  bookingId: string,
  reason: string | undefined,
  correlationId: string
): Promise<BookingDto> {
  const { dto, customerUserId } = await prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
      include: BOOKING_INCLUDE,
    });
    if (!booking) {
      throw new NotFoundError('Booking not found');
    }
    if (booking.driverProfile.userId !== driverUserId) {
      throw new ForbiddenError('You cannot reject a booking assigned to another driver');
    }
    assertValidBookingTransition(booking.status, 'REJECTED');

    const updated = await tx.booking.update({
      where: { id: booking.id },
      data: {
        status: 'REJECTED',
        endReason: 'DRIVER_DECLINED',
        rejectionReason: reason ?? null,
        respondedAt: new Date(),
        auditEvents: {
          create: {
            actorUserId: driverUserId,
            fromStatus: booking.status,
            toStatus: 'REJECTED',
            reason: reason ?? null,
            correlationId,
          },
        },
      },
      include: BOOKING_INCLUDE,
    });

    return { dto: mapBookingToDto(updated), customerUserId: updated.customerUserId };
  });

  await refundPrepaymentForBooking(dto.id, 'Driver declined the booking');

  await dispatchNotification({
    recipientUserId: customerUserId,
    category: 'BOOKING',
    eventKey: 'booking.rejected',
    idempotencyKey: `booking.rejected:${dto.id}`,
    titleKey: 'notifications.events.bookingRejectedTitle',
    bodyKey: 'notifications.events.bookingRejectedBody',
    params: { bookingRef: dto.bookingRef },
    actionUrl: '/customer/bookings',
  });

  return dto;
}
