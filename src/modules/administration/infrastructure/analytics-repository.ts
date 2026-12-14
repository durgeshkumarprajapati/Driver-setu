import { Prisma } from '@/generated/prisma/client';
import {
  averageFarePaise,
  completionRate,
  computeDeltas,
  enumerateDayKeys,
  fillDailySeries,
  isEmptyKpis,
  previousRange,
  type AnalyticsDeltas,
  type AnalyticsKpis,
  type DailyPoint,
  type DateRange,
} from '@/modules/administration/domain/analytics';
import { UNPAID_ENTRY_WHERE } from '@/modules/administration/infrastructure/settlement-repository';
import { prisma } from '@/shared/database/prisma';

/** Payment statuses that mean money was captured at some point (refunds are reported separately). */
const CAPTURED_STATUSES = ['CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED'] as const;

export interface TopDriverDto {
  driverProfileId: string;
  name: string;
  completedTrips: number;
  netEarningsPaise: number;
}

export interface BookingStatusCountDto {
  status: 'REQUESTED' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED';
  count: number;
}

export interface AnalyticsReportDto {
  range: { preset: string; from: string; to: string; days: number };
  previousRange: { from: string; to: string };
  includeDemo: boolean;
  kpis: AnalyticsKpis;
  previous: AnalyticsKpis;
  deltas: AnalyticsDeltas;
  /** Point-in-time figures, independent of the selected range. */
  snapshot: { pendingSettlementLiabilityPaise: number; cashCommissionDuePaise: number };
  bookingsByStatus: BookingStatusCountDto[];
  daily: DailyPoint[];
  topByTrips: TopDriverDto[];
  topByEarnings: TopDriverDto[];
  isEmpty: boolean;
  generatedAt: string;
}

function ts(d: Date) {
  // Explicit cast: the instant is compared as a UTC `timestamp` column regardless of session TZ.
  return Prisma.sql`(${d.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;
}

async function computeKpis(range: DateRange, includeDemo: boolean): Promise<AnalyticsKpis> {
  const created = { gte: range.start, lt: range.endExclusive };
  const bookingDemo = includeDemo ? {} : { isDemoData: false };
  const paymentDemo = includeDemo ? {} : { isDemoData: false };
  const ledgerDemo = includeDemo ? {} : { isDemoDerived: false };
  const completedTripWhere = { status: 'TRIP_COMPLETED' as const, completedAt: created };
  const capturedWhere = {
    status: { in: [...CAPTURED_STATUSES] },
    trip: completedTripWhere,
    ...paymentDemo,
  };

  const [
    statusGroups,
    completedTrips,
    cashAgg,
    onlineAgg,
    refundAgg,
    commissionAgg,
    netPayableAgg,
    feeAgg,
    newCustomers,
    newDrivers,
    activeGroups,
    prepayGroups,
    prepayPaid,
  ] = await Promise.all([
    prisma.booking.groupBy({
      by: ['status'],
      where: { createdAt: created, ...bookingDemo },
      _count: { _all: true },
    }),
    prisma.trip.count({
      where: { ...completedTripWhere, booking: bookingDemo },
    }),
    prisma.payment.aggregate({
      where: { ...capturedWhere, provider: 'cash' },
      _sum: { amountPaise: true },
      _count: { _all: true },
    }),
    prisma.payment.aggregate({
      where: { ...capturedWhere, NOT: { provider: 'cash' } },
      _sum: { amountPaise: true },
      _count: { _all: true },
    }),
    prisma.refund.aggregate({
      where: { status: 'PROCESSED', createdAt: created, payment: paymentDemo },
      _sum: { amountPaise: true },
      _count: { _all: true },
    }),
    // EARNING commission plus the (negative) commission of REFUND_ADJUSTMENT rows = net commission.
    prisma.driverEarningLedgerEntry.aggregate({
      where: { createdAt: created, ...ledgerDemo },
      _sum: { commissionPaise: true },
    }),
    prisma.driverEarningLedgerEntry.aggregate({
      where: { createdAt: created, status: { not: 'CASH_COLLECTED' }, ...ledgerDemo },
      _sum: { driverNetPaise: true },
    }),
    // Cancellation / no-show fees: platform commission and driver share (reversed fees excluded).
    prisma.bookingCancellationFee.aggregate({
      where: { createdAt: created, status: { not: 'REVERSED' }, ...ledgerDemo },
      _sum: { commissionPaise: true, driverNetPaise: true },
    }),
    prisma.user.count({
      where: {
        createdAt: created,
        roleAssignments: { some: { role: 'CUSTOMER' } },
      },
    }),
    prisma.driverProfile.count({ where: { createdAt: created, ...bookingDemo } }),
    prisma.booking.groupBy({
      by: ['driverProfileId'],
      where: { trip: { is: completedTripWhere }, ...bookingDemo },
      _count: { _all: true },
    }),
    prisma.bookingPrepayment.groupBy({
      by: ['status'],
      where: { createdAt: created, booking: bookingDemo },
      _count: { _all: true },
    }),
    prisma.bookingPrepayment.count({
      where: { createdAt: created, capturedAt: { not: null }, booking: bookingDemo },
    }),
  ]);

  const byStatus = (s: string) => statusGroups.find((g) => g.status === s)?._count._all ?? 0;
  const prepayBy = (s: string) => prepayGroups.find((g) => g.status === s)?._count._all ?? 0;
  const cashPaise = cashAgg._sum.amountPaise ?? 0;
  const onlinePaise = onlineAgg._sum.amountPaise ?? 0;
  const cashTrips = cashAgg._count._all;
  const onlineTrips = onlineAgg._count._all;
  const gmvPaise = cashPaise + onlinePaise;
  const cancelled = byStatus('CANCELLED');
  const rejected = byStatus('REJECTED');

  return {
    bookingsRequested: statusGroups.reduce((acc, g) => acc + g._count._all, 0),
    bookingsAccepted: byStatus('ACCEPTED'),
    bookingsCompleted: completedTrips,
    bookingsCancelled: cancelled,
    bookingsRejected: rejected,
    completionRate: completionRate(completedTrips, cancelled, rejected),
    gmvPaise,
    refundsPaise: refundAgg._sum.amountPaise ?? 0,
    refundsCount: refundAgg._count._all,
    commissionPaise: (commissionAgg._sum.commissionPaise ?? 0) + (feeAgg._sum.commissionPaise ?? 0),
    driverNetPayablePaise:
      (netPayableAgg._sum.driverNetPaise ?? 0) + (feeAgg._sum.driverNetPaise ?? 0),
    cashPaise,
    cashTrips,
    onlinePaise,
    onlineTrips,
    averageFarePaise: averageFarePaise(gmvPaise, cashTrips + onlineTrips),
    newCustomers,
    newDrivers,
    activeDrivers: activeGroups.length,
    prepayPaid,
    prepayRefunded: prepayBy('REFUNDED'),
    prepayExpired: prepayBy('EXPIRED'),
  };
}

type DayCountRow = { day: string; n: bigint | number };
type DayTripRow = { day: string; completed: bigint | number; gmv: bigint | number };
type DaySumRow = { day: string; total: bigint | number };

const IST_DAY = (col: Prisma.Sql) =>
  Prisma.sql`to_char((${col} AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')`;

async function computeDaily(range: DateRange, includeDemo: boolean): Promise<DailyPoint[]> {
  const lo = ts(range.start);
  const hi = ts(range.endExclusive);
  const bookingDemo = includeDemo ? Prisma.empty : Prisma.sql`AND b."isDemoData" = false`;
  const paymentDemo = includeDemo ? Prisma.empty : Prisma.sql`AND p."isDemoData" = false`;
  const ledgerDemo = includeDemo ? Prisma.empty : Prisma.sql`AND e."isDemoDerived" = false`;

  const [bookings, trips, commission] = await Promise.all([
    prisma.$queryRaw<DayCountRow[]>`
      SELECT ${IST_DAY(Prisma.sql`b."createdAt"`)} AS day, COUNT(*) AS n
      FROM "Booking" b
      WHERE b."createdAt" >= ${lo} AND b."createdAt" < ${hi} ${bookingDemo}
      GROUP BY 1`,
    prisma.$queryRaw<DayTripRow[]>`
      SELECT ${IST_DAY(Prisma.sql`t."completedAt"`)} AS day,
             COUNT(DISTINCT t.id) AS completed,
             COALESCE(SUM(p."amountPaise"), 0) AS gmv
      FROM "Trip" t
      JOIN "Booking" b ON b.id = t."bookingId"
      LEFT JOIN "Payment" p ON p."tripId" = t.id
        AND p.status IN ('CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED') ${paymentDemo}
      WHERE t.status = 'TRIP_COMPLETED'
        AND t."completedAt" >= ${lo} AND t."completedAt" < ${hi} ${bookingDemo}
      GROUP BY 1`,
    prisma.$queryRaw<DaySumRow[]>`
      SELECT ${IST_DAY(Prisma.sql`e."createdAt"`)} AS day, COALESCE(SUM(e."commissionPaise"), 0) AS total
      FROM "DriverEarningLedgerEntry" e
      WHERE e."createdAt" >= ${lo} AND e."createdAt" < ${hi} ${ledgerDemo}
      GROUP BY 1`,
  ]);

  return fillDailySeries(enumerateDayKeys(range.from, range.to), [
    ...bookings.map((r) => ({ date: r.day, bookings: Number(r.n) })),
    ...trips.map((r) => ({ date: r.day, completed: Number(r.completed), gmvPaise: Number(r.gmv) })),
    ...commission.map((r) => ({ date: r.day, commissionPaise: Number(r.total) })),
  ]);
}

async function computeTopDrivers(
  range: DateRange,
  includeDemo: boolean
): Promise<{ byTrips: TopDriverDto[]; byEarnings: TopDriverDto[] }> {
  const created = { gte: range.start, lt: range.endExclusive };
  const [tripGroups, earningGroups] = await Promise.all([
    prisma.booking.groupBy({
      by: ['driverProfileId'],
      where: {
        trip: { is: { status: 'TRIP_COMPLETED', completedAt: created } },
        ...(includeDemo ? {} : { isDemoData: false }),
      },
      _count: { _all: true },
      orderBy: [{ _count: { driverProfileId: 'desc' } }, { driverProfileId: 'asc' }],
      take: 10,
    }),
    prisma.driverEarningLedgerEntry.groupBy({
      by: ['driverProfileId'],
      where: { createdAt: created, ...(includeDemo ? {} : { isDemoDerived: false }) },
      _sum: { driverNetPaise: true },
      orderBy: [{ _sum: { driverNetPaise: 'desc' } }, { driverProfileId: 'asc' }],
      take: 10,
    }),
  ]);

  const ids = [
    ...new Set([
      ...tripGroups.map((g) => g.driverProfileId),
      ...earningGroups.map((g) => g.driverProfileId),
    ]),
  ];
  const [profiles, tripCounts, earnings] = await Promise.all([
    prisma.driverProfile.findMany({
      where: { id: { in: ids } },
      select: { id: true, displayName: true, user: { select: { fullName: true } } },
    }),
    prisma.booking.groupBy({
      by: ['driverProfileId'],
      where: {
        driverProfileId: { in: ids },
        trip: { is: { status: 'TRIP_COMPLETED', completedAt: created } },
        ...(includeDemo ? {} : { isDemoData: false }),
      },
      _count: { _all: true },
    }),
    prisma.driverEarningLedgerEntry.groupBy({
      by: ['driverProfileId'],
      where: {
        driverProfileId: { in: ids },
        createdAt: created,
        ...(includeDemo ? {} : { isDemoDerived: false }),
      },
      _sum: { driverNetPaise: true },
    }),
  ]);
  const nameOf = new Map(profiles.map((p) => [p.id, p.displayName ?? p.user.fullName]));
  const trips = new Map(tripCounts.map((g) => [g.driverProfileId, g._count._all]));
  const net = new Map(earnings.map((g) => [g.driverProfileId, g._sum.driverNetPaise ?? 0]));
  const dto = (id: string): TopDriverDto => ({
    driverProfileId: id,
    name: nameOf.get(id) ?? id,
    completedTrips: trips.get(id) ?? 0,
    netEarningsPaise: net.get(id) ?? 0,
  });
  return {
    byTrips: tripGroups.map((g) => dto(g.driverProfileId)),
    byEarnings: earningGroups.map((g) => dto(g.driverProfileId)),
  };
}

export async function getAnalyticsReportRepo(
  range: DateRange,
  includeDemo: boolean
): Promise<AnalyticsReportDto> {
  const prev = previousRange(range);
  const [kpis, previous, daily, top, statusGroups, liabilityAgg, feeLiabilityAgg, cashDueAgg] =
    await Promise.all([
      computeKpis(range, includeDemo),
      computeKpis(prev, includeDemo),
      computeDaily(range, includeDemo),
      computeTopDrivers(range, includeDemo),
      prisma.booking.groupBy({
        by: ['status'],
        where: {
          createdAt: { gte: range.start, lt: range.endExclusive },
          ...(includeDemo ? {} : { isDemoData: false }),
        },
        _count: { _all: true },
      }),
      prisma.driverEarningLedgerEntry.aggregate({
        where: { ...UNPAID_ENTRY_WHERE, ...(includeDemo ? {} : { isDemoDerived: false }) },
        _sum: { driverNetPaise: true },
      }),
      // Cancellation fees owed to drivers and not yet paid are part of the settlement liability.
      prisma.bookingCancellationFee.aggregate({
        where: { status: 'PENDING_SETTLEMENT', ...(includeDemo ? {} : { isDemoDerived: false }) },
        _sum: { driverNetPaise: true },
      }),
      // Outstanding cash commission only: dues already netted against a payout are no longer owed.
      prisma.driverEarningLedgerEntry.aggregate({
        where: {
          status: 'CASH_COLLECTED',
          cashDuesRecoveredAt: null,
          ...(includeDemo ? {} : { isDemoDerived: false }),
        },
        _sum: { commissionPaise: true },
      }),
    ]);

  const order = ['REQUESTED', 'ACCEPTED', 'REJECTED', 'CANCELLED'] as const;
  return {
    range: { preset: range.preset, from: range.from, to: range.to, days: range.days },
    previousRange: { from: prev.from, to: prev.to },
    includeDemo,
    kpis,
    previous,
    deltas: computeDeltas(kpis, previous),
    snapshot: {
      pendingSettlementLiabilityPaise:
        (liabilityAgg._sum.driverNetPaise ?? 0) + (feeLiabilityAgg._sum.driverNetPaise ?? 0),
      cashCommissionDuePaise: cashDueAgg._sum.commissionPaise ?? 0,
    },
    bookingsByStatus: order.map((status) => ({
      status,
      count: statusGroups.find((g) => g.status === status)?._count._all ?? 0,
    })),
    daily,
    topByTrips: top.byTrips,
    topByEarnings: top.byEarnings,
    isEmpty: isEmptyKpis(kpis),
    generatedAt: new Date().toISOString(),
  };
}
