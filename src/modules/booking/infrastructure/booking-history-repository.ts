import type { Prisma } from '@/generated/prisma/client';
import {
  BOOKING_HISTORY_PAGE_SIZE,
  buildBookingHistoryWhere,
  buildBookingTimeline,
  computeTotalPages,
  deriveBookingDisplayStatus,
  type BookingDetailDto,
  type BookingHistoryFilters,
  type BookingHistoryItem,
  type BookingHistoryPage,
} from '@/modules/booking/domain/booking-history';
import { estimateBookingFarePaise } from '@/modules/booking/domain/booking-fare';
import { listCustomerRefunds } from '@/modules/payment/infrastructure/refund-tracking-repository';
import { prisma } from '@/shared/database/prisma';
import { NotFoundError } from '@/shared/errors';

const HISTORY_INCLUDE = {
  customer: { select: { fullName: true } },
  driverProfile: {
    select: { displayName: true, user: { select: { fullName: true } } },
  },
  prepayment: { select: { status: true } },
  trip: { select: { id: true, status: true } },
} satisfies Prisma.BookingInclude;

type HistoryRow = Prisma.BookingGetPayload<{ include: typeof HISTORY_INCLUDE }>;

function mapHistoryRow(row: HistoryRow): BookingHistoryItem {
  const tripStatus = row.trip?.status ?? null;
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
    displayStatus: deriveBookingDisplayStatus(row.status, tripStatus),
    tripId: row.trip?.id ?? null,
    tripStatus,
  };
}

/**
 * Paged, filtered booking history of ONE customer. Every relation used for display is optional-safe
 * (no inner joins), so no booking can disappear from the list; the total comes from the same filter.
 */
export async function listBookingHistoryRepo(
  customerUserId: string,
  filters: BookingHistoryFilters,
  pageSize: number = BOOKING_HISTORY_PAGE_SIZE,
  now: Date = new Date()
): Promise<BookingHistoryPage> {
  const where = buildBookingHistoryWhere(customerUserId, filters, now);
  const total = await prisma.booking.count({ where });
  const totalPages = computeTotalPages(total, pageSize);
  const page = Math.min(Math.max(1, filters.page), totalPages);
  const rows = await prisma.booking.findMany({
    where,
    include: HISTORY_INCLUDE,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * pageSize,
    take: pageSize,
  });
  return { items: rows.map(mapHistoryRow), total, page, pageSize, totalPages };
}

/** Full detail of one booking; NotFoundError when it does not exist OR belongs to someone else. */
export async function getCustomerBookingDetailRepo(
  customerUserId: string,
  bookingId: string,
  options: { hourlyBasePaise?: number | null } = {}
): Promise<BookingDetailDto> {
  const row = await prisma.booking.findFirst({
    where: { id: bookingId, customerUserId },
    include: {
      ...HISTORY_INCLUDE,
      driverProfile: {
        select: {
          id: true,
          displayName: true,
          experienceYears: true,
          user: { select: { fullName: true } },
        },
      },
      prepayment: {
        select: { status: true, amountPaise: true, capturedAt: true, refundedAt: true },
      },
      trip: {
        select: {
          id: true,
          status: true,
          startedAt: true,
          completedAt: true,
          events: {
            select: { id: true, eventType: true, outcome: true, createdAt: true },
            orderBy: { createdAt: 'asc' },
          },
        },
      },
      payment: {
        select: {
          paymentRef: true,
          status: true,
          amountPaise: true,
          refundedPaise: true,
          provider: true,
        },
      },
      auditEvents: {
        select: { id: true, toStatus: true, reason: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
      },
      review: { select: { rating: true } },
      _count: { select: { disputes: true } },
    },
  });
  if (!row) throw new NotFoundError('Booking not found');

  // Public driver info only: published reviews, never contact or KYC data
  const [ratingAgg, refunds] = await Promise.all([
    prisma.tripReview.aggregate({
      where: { driverProfileId: row.driverProfile.id, moderationStatus: 'PUBLISHED' },
      _avg: { rating: true },
      _count: { _all: true },
    }),
    listCustomerRefunds(customerUserId, { bookingId }),
  ]);

  const item = mapHistoryRow(row);
  const tripCompleted = row.trip?.status === 'TRIP_COMPLETED';
  // Open = not yet started (an accepted booking whose trip has begun or finished is no longer changeable)
  const open = item.displayStatus === 'REQUESTED' || item.displayStatus === 'ACCEPTED';

  const paymentAmount = row.payment?.amountPaise ?? row.prepayment?.amountPaise ?? null;
  const fareEstimatePaise =
    paymentAmount ??
    (options.hourlyBasePaise
      ? estimateBookingFarePaise(options.hourlyBasePaise, row.durationHours) || null
      : null);

  return {
    booking: item,
    driver: {
      displayName: item.driverDisplayName,
      experienceYears: row.driverProfile.experienceYears,
      ratingAverage:
        ratingAgg._count._all > 0 && ratingAgg._avg.rating !== null
          ? Math.round(ratingAgg._avg.rating * 10) / 10
          : null,
      reviewCount: ratingAgg._count._all,
    },
    trip: row.trip
      ? {
          id: row.trip.id,
          status: row.trip.status,
          startedAt: row.trip.startedAt ? row.trip.startedAt.toISOString() : null,
          completedAt: row.trip.completedAt ? row.trip.completedAt.toISOString() : null,
        }
      : null,
    payment: row.payment
      ? {
          paymentRef: row.payment.paymentRef,
          status: row.payment.status,
          amountPaise: row.payment.amountPaise,
          refundedPaise: row.payment.refundedPaise,
          method: row.payment.provider === 'cash' ? 'CASH' : 'ONLINE',
        }
      : null,
    prepayment: row.prepayment
      ? {
          status: row.prepayment.status,
          amountPaise: row.prepayment.amountPaise,
          capturedAt: row.prepayment.capturedAt ? row.prepayment.capturedAt.toISOString() : null,
          refundedAt: row.prepayment.refundedAt ? row.prepayment.refundedAt.toISOString() : null,
        }
      : null,
    fareEstimatePaise,
    refunds,
    timeline: buildBookingTimeline({
      booking: row,
      hasTrip: Boolean(row.trip),
      auditEvents: row.auditEvents,
      tripEvents: row.trip?.events ?? [],
      prepayment: row.prepayment,
    }),
    reviewRating: row.review?.rating ?? null,
    disputeCount: row._count.disputes,
    actions: {
      canCancel: open,
      canReschedule: open,
      canReview: tripCompleted && !row.review,
      canDispute: tripCompleted,
    },
  };
}
