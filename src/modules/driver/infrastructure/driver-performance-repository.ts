import { getDriverProfileIdForUser } from '@/modules/driver/infrastructure/driver-availability-repository';
import { prisma } from '@/shared/database/prisma';
import { NotFoundError } from '@/shared/errors';

export interface DriverPerformanceReviewDto {
  id: string;
  bookingRef: string;
  customerName: string;
  rating: number;
  comment: string | null;
  createdAt: string;
}

export interface DriverPerformanceSummaryDto {
  driverProfileId: string;
  displayName: string;
  onboardingStatus: string;
  totalBookings: number;
  acceptedBookings: number;
  rejectedBookings: number;
  cancelledBookings: number;
  completedTrips: number;
  publishedReviewCount: number;
  averageRating: number | null;
  ratingBreakdown: Record<1 | 2 | 3 | 4 | 5, number>;
  recentReviews: DriverPerformanceReviewDto[];
}

export async function getDriverPerformanceSummaryRepo(
  driverUserId: string
): Promise<DriverPerformanceSummaryDto> {
  const driverProfileId = await getDriverProfileIdForUser(driverUserId);

  const [profile, bookingGroups, completedTrips, publishedReviews] = await Promise.all([
    prisma.driverProfile.findUnique({
      where: { id: driverProfileId },
      select: {
        id: true,
        displayName: true,
        onboardingStatus: true,
        user: { select: { fullName: true } },
      },
    }),
    prisma.booking.groupBy({
      by: ['status'],
      where: { driverProfileId },
      _count: { _all: true },
    }),
    prisma.trip.count({
      where: {
        status: 'TRIP_COMPLETED',
        booking: { driverProfileId },
      },
    }),
    prisma.tripReview.findMany({
      where: {
        driverProfileId,
        moderationStatus: 'PUBLISHED',
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        rating: true,
        comment: true,
        createdAt: true,
        booking: { select: { bookingRef: true } },
        customer: { select: { fullName: true } },
      },
    }),
  ]);

  if (!profile) {
    throw new NotFoundError('Driver profile not found');
  }

  let totalBookings = 0;
  let acceptedBookings = 0;
  let rejectedBookings = 0;
  let cancelledBookings = 0;

  for (const g of bookingGroups) {
    totalBookings += g._count._all;
    if (g.status === 'ACCEPTED') acceptedBookings = g._count._all;
    if (g.status === 'REJECTED') rejectedBookings = g._count._all;
    if (g.status === 'CANCELLED') cancelledBookings = g._count._all;
  }

  const ratingBreakdown: Record<1 | 2 | 3 | 4 | 5, number> = {
    5: 0,
    4: 0,
    3: 0,
    2: 0,
    1: 0,
  };

  let ratingSum = 0;
  for (const r of publishedReviews) {
    ratingSum += r.rating;
    if (r.rating >= 1 && r.rating <= 5) {
      ratingBreakdown[r.rating as 1 | 2 | 3 | 4 | 5] += 1;
    }
  }

  const publishedReviewCount = publishedReviews.length;
  const averageRating =
    publishedReviewCount > 0 ? Number((ratingSum / publishedReviewCount).toFixed(2)) : null;

  return {
    driverProfileId: profile.id,
    displayName: profile.displayName ?? profile.user.fullName,
    onboardingStatus: profile.onboardingStatus,
    totalBookings,
    acceptedBookings,
    rejectedBookings,
    cancelledBookings,
    completedTrips,
    publishedReviewCount,
    averageRating,
    ratingBreakdown,
    recentReviews: publishedReviews.slice(0, 10).map((r) => ({
      id: r.id,
      bookingRef: r.booking.bookingRef,
      customerName: r.customer.fullName,
      rating: r.rating,
      comment: r.comment,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}
