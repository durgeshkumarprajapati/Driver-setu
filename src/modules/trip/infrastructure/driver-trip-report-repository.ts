import type { Prisma } from '@/generated/prisma/client';
import { computeTotalPages } from '@/modules/booking/domain/booking-history';
import {
  buildDriverTripReportWhere,
  deriveDriverTripRowStatus,
  DRIVER_TRIP_EXPORT_ROW_LIMIT,
  type DriverTripReportFilters,
  type DriverTripReportPage,
  type DriverTripReportRow,
  type DriverTripReportSummary,
} from '@/modules/trip/domain/driver-trip-report';
import { prisma } from '@/shared/database/prisma';
import { NotFoundError } from '@/shared/errors';

async function getDriverProfileId(driverUserId: string): Promise<string> {
  const profile = await prisma.driverProfile.findUnique({
    where: { userId: driverUserId },
    select: { id: true },
  });
  if (!profile) throw new NotFoundError('Driver profile not found');
  return profile.id;
}

function reportInclude(driverProfileId: string) {
  return {
    trip: {
      select: {
        id: true,
        status: true,
        earningEntries: {
          where: { driverProfileId },
          select: {
            entryType: true,
            status: true,
            grossAmountPaise: true,
            commissionPaise: true,
            driverNetPaise: true,
          },
        },
      },
    },
    payment: { select: { provider: true } },
  } satisfies Prisma.BookingInclude;
}

type ReportRow = Prisma.BookingGetPayload<{ include: ReturnType<typeof reportInclude> }>;

function mapRow(row: ReportRow): DriverTripReportRow {
  const entries = row.trip?.earningEntries ?? [];
  // Refund adjustments are stored as negative entries, so a plain sum is the net position
  const grossPaise = entries.reduce((a, e) => a + e.grossAmountPaise, 0);
  const commissionPaise = entries.reduce((a, e) => a + e.commissionPaise, 0);
  const netPaise = entries.reduce((a, e) => a + e.driverNetPaise, 0);
  const earning = entries.find((e) => e.entryType === 'EARNING');
  return {
    bookingId: row.id,
    tripId: row.trip?.id ?? null,
    bookingRef: row.bookingRef,
    scheduledStartAt: row.scheduledStartAt.toISOString(),
    status: deriveDriverTripRowStatus(row.status, row.trip?.status ?? null),
    durationHours: row.durationHours,
    pickupCity: row.pickupCity,
    paymentMethod: row.payment
      ? row.payment.provider === 'cash'
        ? 'CASH'
        : 'ONLINE'
      : row.preferredPaymentMethod === 'CASH' || row.preferredPaymentMethod === 'ONLINE'
        ? row.preferredPaymentMethod
        : null,
    grossPaise,
    commissionPaise,
    netPaise,
    earningStatus: earning?.status ?? null,
  };
}

/** Aggregates for the WHOLE filtered set (not just the current page). */
async function summarize(
  driverProfileId: string,
  where: Prisma.BookingWhereInput,
  total: number
): Promise<DriverTripReportSummary> {
  const completedWhere: Prisma.BookingWhereInput = {
    AND: [where, { status: 'ACCEPTED', trip: { is: { status: 'TRIP_COMPLETED' } } }],
  };
  const [completedTrips, hours, ledger] = await Promise.all([
    prisma.booking.count({ where: completedWhere }),
    prisma.booking.aggregate({ where: completedWhere, _sum: { durationHours: true } }),
    prisma.driverEarningLedgerEntry.aggregate({
      where: { driverProfileId, trip: { is: { booking: { is: where } } } },
      _sum: { grossAmountPaise: true, commissionPaise: true, driverNetPaise: true },
    }),
  ]);
  return {
    trips: total,
    completedTrips,
    totalHours: hours._sum.durationHours ?? 0,
    grossPaise: ledger._sum.grossAmountPaise ?? 0,
    commissionPaise: ledger._sum.commissionPaise ?? 0,
    netPaise: ledger._sum.driverNetPaise ?? 0,
  };
}

export async function getDriverTripReportRepo(
  driverUserId: string,
  filters: DriverTripReportFilters,
  paging: { page: number; pageSize: number }
): Promise<DriverTripReportPage> {
  const driverProfileId = await getDriverProfileId(driverUserId);
  const where = buildDriverTripReportWhere(driverUserId, filters);
  const total = await prisma.booking.count({ where });
  const totalPages = computeTotalPages(total, paging.pageSize);
  const page = Math.min(Math.max(1, paging.page), totalPages);
  const [rows, summary] = await Promise.all([
    prisma.booking.findMany({
      where,
      include: reportInclude(driverProfileId),
      orderBy: [{ scheduledStartAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * paging.pageSize,
      take: paging.pageSize,
    }),
    summarize(driverProfileId, where, total),
  ]);
  return {
    rows: rows.map(mapRow),
    total,
    page,
    pageSize: paging.pageSize,
    totalPages,
    summary,
  };
}

/** Up to DRIVER_TRIP_EXPORT_ROW_LIMIT rows (newest first) plus whether more existed. */
export async function listDriverTripReportForExportRepo(
  driverUserId: string,
  filters: DriverTripReportFilters
): Promise<{ rows: DriverTripReportRow[]; truncated: boolean }> {
  const driverProfileId = await getDriverProfileId(driverUserId);
  const where = buildDriverTripReportWhere(driverUserId, filters);
  const rows = await prisma.booking.findMany({
    where,
    include: reportInclude(driverProfileId),
    orderBy: [{ scheduledStartAt: 'desc' }, { id: 'desc' }],
    take: DRIVER_TRIP_EXPORT_ROW_LIMIT + 1,
  });
  const truncated = rows.length > DRIVER_TRIP_EXPORT_ROW_LIMIT;
  return {
    rows: rows.slice(0, DRIVER_TRIP_EXPORT_ROW_LIMIT).map(mapRow),
    truncated,
  };
}
