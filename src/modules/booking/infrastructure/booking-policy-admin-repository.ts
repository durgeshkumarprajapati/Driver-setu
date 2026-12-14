import { prisma } from '@/shared/database/prisma';

export interface NoShowReportRowDto {
  id: string;
  bookingId: string;
  bookingRef: string;
  party: 'CUSTOMER' | 'DRIVER';
  reportedByRole: 'CUSTOMER' | 'DRIVER' | 'ADMIN';
  reporterName: string;
  note: string | null;
  status: 'APPLIED' | 'REVERSED';
  feePaise: number;
  feeStatus: 'PENDING_SETTLEMENT' | 'SETTLED' | 'REVERSED' | null;
  feeInPayout: boolean;
  createdAt: string;
  reversedAt: string | null;
  reversalReason: string | null;
}

export interface StruckDriverDto {
  driverProfileId: string;
  name: string;
  noShowStrikes: number;
}

export async function listNoShowReports(limit = 50): Promise<NoShowReportRowDto[]> {
  const rows = await prisma.bookingNoShowReport.findMany({
    orderBy: { createdAt: 'desc' },
    take: Math.min(Math.max(limit, 1), 200),
    include: {
      booking: { select: { bookingRef: true, cancellationFee: true } },
    },
  });
  const reporters = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.reportedByUserId))] } },
    select: { id: true, fullName: true },
  });
  const nameOf = new Map(reporters.map((u) => [u.id, u.fullName]));
  return rows.map((r) => ({
    id: r.id,
    bookingId: r.bookingId,
    bookingRef: r.booking.bookingRef,
    party: r.party,
    reportedByRole: r.reportedByRole as NoShowReportRowDto['reportedByRole'],
    reporterName: nameOf.get(r.reportedByUserId) ?? '-',
    note: r.note,
    status: r.status,
    feePaise: r.booking.cancellationFee?.feePaise ?? 0,
    feeStatus: r.booking.cancellationFee?.status ?? null,
    feeInPayout: Boolean(r.booking.cancellationFee?.payoutId),
    createdAt: r.createdAt.toISOString(),
    reversedAt: r.reversedAt ? r.reversedAt.toISOString() : null,
    reversalReason: r.reversalReason,
  }));
}

export async function listDriversWithStrikes(limit = 100): Promise<StruckDriverDto[]> {
  const rows = await prisma.driverProfile.findMany({
    where: { noShowStrikes: { gt: 0 } },
    orderBy: [{ noShowStrikes: 'desc' }, { updatedAt: 'desc' }],
    take: limit,
    select: {
      id: true,
      noShowStrikes: true,
      displayName: true,
      user: { select: { fullName: true } },
    },
  });
  return rows.map((d) => ({
    driverProfileId: d.id,
    name: d.displayName ?? d.user.fullName,
    noShowStrikes: d.noShowStrikes,
  }));
}
