import { prisma } from '@/shared/database/prisma';

export interface AdminDashboardOverviewDto {
  pendingKycCount: number;
  revenue: {
    monthToDatePaise: number;
    previousMonthPaise: number;
    includesDemoData: boolean;
  };
  openDisputeCount: number;
  verifiedDriverCount: number;
  customerCount: number;
  activeTripCount: number;
  completedTripCount: number;
  cancelledOrRejectedPct: number;
  trend: Array<{ date: string; paise: number }>;
  statusSplit: {
    total: number;
    completed: number;
    inProgress: number;
    cancelledOrRejected: number;
    requested: number;
  };
  recentBookings: Array<{
    id: string;
    bookingRef: string;
    customerName: string;
    driverName: string;
    city: string;
    farePaise: number | null;
    status:
      | 'REQUESTED'
      | 'ACCEPTED'
      | 'REJECTED'
      | 'CANCELLED'
      | 'DRIVER_EN_ROUTE'
      | 'DRIVER_ARRIVED'
      | 'TRIP_IN_PROGRESS'
      | 'TRIP_COMPLETED';
  }>;
}

const ACTIVE_TRIP_STATUSES = [
  'ACCEPTED_PENDING_START',
  'DRIVER_EN_ROUTE',
  'DRIVER_ARRIVED',
  'TRIP_IN_PROGRESS',
] as const;

// Payments that have actually been captured (money received, possibly refunded later).
const CAPTURED_STATUSES = ['CAPTURED', 'REFUND_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED'] as const;

function utcDayKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Read-only aggregates for the admin dashboard. Every figure comes from the database;
 * nothing is estimated. Platform commission is intentionally NOT computed (OBD-03).
 */
export async function getAdminDashboardOverviewRepo(
  now = new Date()
): Promise<AdminDashboardOverviewDto> {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const prevMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const trendStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6)
  );

  const [
    pendingKycCount,
    openDisputeCount,
    verifiedDriverCount,
    customerCount,
    activeTripCount,
    completedTripCount,
    totalBookings,
    requestedBookings,
    cancelledOrRejected,
    mtdAgg,
    prevAgg,
    demoMtd,
    trendPayments,
    recent,
  ] = await Promise.all([
    prisma.driverKycDocument.count({ where: { status: 'PENDING' } }),
    prisma.tripDispute.count({ where: { status: { in: ['OPEN', 'UNDER_REVIEW'] } } }),
    prisma.driverProfile.count({ where: { onboardingStatus: 'APPROVED' } }),
    prisma.customerProfile.count(),
    prisma.trip.count({ where: { status: { in: [...ACTIVE_TRIP_STATUSES] } } }),
    prisma.trip.count({ where: { status: 'TRIP_COMPLETED' } }),
    prisma.booking.count(),
    prisma.booking.count({ where: { status: 'REQUESTED' } }),
    prisma.booking.count({ where: { status: { in: ['CANCELLED', 'REJECTED'] } } }),
    prisma.payment.aggregate({
      _sum: { amountPaise: true, refundedPaise: true },
      where: { status: { in: [...CAPTURED_STATUSES] }, capturedAt: { gte: monthStart } },
    }),
    prisma.payment.aggregate({
      _sum: { amountPaise: true, refundedPaise: true },
      where: {
        status: { in: [...CAPTURED_STATUSES] },
        capturedAt: { gte: prevMonthStart, lt: monthStart },
      },
    }),
    prisma.payment.count({
      where: {
        status: { in: [...CAPTURED_STATUSES] },
        capturedAt: { gte: monthStart },
        isDemoData: true,
      },
    }),
    prisma.payment.findMany({
      where: { status: { in: [...CAPTURED_STATUSES] }, capturedAt: { gte: trendStart } },
      select: { capturedAt: true, amountPaise: true, refundedPaise: true },
    }),
    prisma.booking.findMany({
      orderBy: { createdAt: 'desc' },
      take: 8,
      select: {
        id: true,
        bookingRef: true,
        status: true,
        pickupCity: true,
        customer: { select: { fullName: true } },
        driverProfile: { select: { displayName: true, user: { select: { fullName: true } } } },
        trip: { select: { status: true } },
        payment: { select: { amountPaise: true } },
      },
    }),
  ]);

  const net = (agg: { _sum: { amountPaise: number | null; refundedPaise: number | null } }) =>
    (agg._sum.amountPaise ?? 0) - (agg._sum.refundedPaise ?? 0);

  const byDay = new Map<string, number>();
  for (let i = 0; i < 7; i += 1) {
    byDay.set(utcDayKey(new Date(trendStart.getTime() + i * 86_400_000)), 0);
  }
  for (const p of trendPayments) {
    if (!p.capturedAt) continue;
    const key = utcDayKey(p.capturedAt);
    if (byDay.has(key)) byDay.set(key, (byDay.get(key) ?? 0) + p.amountPaise - p.refundedPaise);
  }

  return {
    pendingKycCount,
    revenue: {
      monthToDatePaise: net(mtdAgg),
      previousMonthPaise: net(prevAgg),
      includesDemoData: demoMtd > 0,
    },
    openDisputeCount,
    verifiedDriverCount,
    customerCount,
    activeTripCount,
    completedTripCount,
    cancelledOrRejectedPct: totalBookings === 0 ? 0 : (cancelledOrRejected / totalBookings) * 100,
    trend: Array.from(byDay, ([date, paise]) => ({ date, paise })),
    statusSplit: {
      total: totalBookings,
      completed: completedTripCount,
      inProgress: activeTripCount,
      cancelledOrRejected,
      requested: requestedBookings,
    },
    recentBookings: recent.map((b) => ({
      id: b.id,
      bookingRef: b.bookingRef,
      customerName: b.customer.fullName,
      driverName: b.driverProfile.displayName ?? b.driverProfile.user.fullName,
      city: b.pickupCity,
      farePaise: b.payment?.amountPaise ?? null,
      status: (b.trip && b.trip.status !== 'ACCEPTED_PENDING_START'
        ? b.trip.status
        : b.status) as AdminDashboardOverviewDto['recentBookings'][number]['status'],
    })),
  };
}
