import type { DateRange } from '@/modules/administration/domain/analytics';
import {
  OPEN_CASH_DUES_WHERE,
  UNPAID_ENTRY_WHERE,
} from '@/modules/administration/infrastructure/settlement-repository';
import { computeStatementTotals, type StatementTotals } from '@/modules/driver/domain/statement';
import { getDriverProfileIdForUser } from '@/modules/driver/infrastructure/driver-availability-repository';
import { prisma } from '@/shared/database/prisma';

export const STATEMENT_MAX_ENTRIES = 1000;

export interface StatementEntryDto {
  id: string;
  tripDate: string;
  bookingRef: string;
  paymentMethod: 'CASH' | 'ONLINE';
  entryType: 'EARNING' | 'REFUND_ADJUSTMENT';
  grossAmountPaise: number;
  commissionPaise: number;
  driverNetPaise: number;
  status: 'PENDING_SETTLEMENT' | 'SETTLED' | 'ADJUSTED' | 'CASH_COLLECTED';
}

export interface StatementPayoutDto {
  id: string;
  payoutRef: string;
  amountPaise: number;
  status: 'PENDING' | 'PROCESSING' | 'SETTLED' | 'FAILED';
  settledAt: string | null;
  manualReference: string | null;
  /** Cash-trip commission netted against this payout (already subtracted from amountPaise). */
  cashDuesRecoveredPaise: number;
  createdAt: string;
}

export interface StatementFeeDto {
  id: string;
  bookingRef: string;
  kind: 'LATE_CANCEL' | 'CUSTOMER_NO_SHOW';
  feePaise: number;
  commissionPaise: number;
  driverNetPaise: number;
  status: 'PENDING_SETTLEMENT' | 'SETTLED' | 'REVERSED';
  createdAt: string;
}

export interface DriverStatementDto {
  range: { preset: string; from: string; to: string };
  totals: StatementTotals & {
    /** Online net + refund adjustments + cancellation fees not yet paid out. */
    pendingSettlementPaise: number;
    settledInPeriodPaise: number;
    /** Cancellation-fee earnings (net of commission, excluding reversed fees) created in the period. */
    feeEarningsPaise: number;
    /** Cash commission still owed right now (all periods): not yet recovered from a payout. */
    cashDuesOutstandingPaise: number;
    /** Cash commission netted against payouts created in the period (failed payouts excluded). */
    cashDuesRecoveredInPeriodPaise: number;
  };
  entries: StatementEntryDto[];
  fees: StatementFeeDto[];
  entriesTruncated: boolean;
  payouts: StatementPayoutDto[];
}

/** Statement for the signed-in driver only: every query is scoped to that driver's profile id. */
export async function getDriverStatementRepo(
  driverUserId: string,
  range: DateRange
): Promise<DriverStatementDto> {
  const driverProfileId = await getDriverProfileIdForUser(driverUserId);
  const created = { gte: range.start, lt: range.endExclusive };

  const [
    groups,
    rows,
    pendingAgg,
    settledAgg,
    payouts,
    feeRows,
    feePendingAgg,
    duesAgg,
    recoveredAgg,
  ] = await Promise.all([
    prisma.driverEarningLedgerEntry.groupBy({
      by: ['entryType', 'status'],
      where: { driverProfileId, createdAt: created },
      _sum: { grossAmountPaise: true, commissionPaise: true, driverNetPaise: true },
    }),
    prisma.driverEarningLedgerEntry.findMany({
      where: { driverProfileId, createdAt: created },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: STATEMENT_MAX_ENTRIES + 1,
      select: {
        id: true,
        entryType: true,
        status: true,
        grossAmountPaise: true,
        commissionPaise: true,
        driverNetPaise: true,
        createdAt: true,
        trip: { select: { completedAt: true, booking: { select: { bookingRef: true } } } },
        payment: { select: { provider: true } },
      },
    }),
    prisma.driverEarningLedgerEntry.aggregate({
      where: { driverProfileId, ...UNPAID_ENTRY_WHERE },
      _sum: { driverNetPaise: true },
    }),
    prisma.driverPayout.aggregate({
      where: { driverProfileId, status: 'SETTLED', settledAt: created },
      _sum: { amountPaise: true },
    }),
    prisma.driverPayout.findMany({
      where: { driverProfileId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        payoutRef: true,
        amountPaise: true,
        status: true,
        settledAt: true,
        manualReference: true,
        cashDuesRecoveredPaise: true,
        createdAt: true,
      },
    }),
    prisma.bookingCancellationFee.findMany({
      where: { driverProfileId, createdAt: created },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: STATEMENT_MAX_ENTRIES,
      select: {
        id: true,
        kind: true,
        feePaise: true,
        commissionPaise: true,
        driverNetPaise: true,
        status: true,
        createdAt: true,
        booking: { select: { bookingRef: true } },
      },
    }),
    prisma.bookingCancellationFee.aggregate({
      where: { driverProfileId, status: 'PENDING_SETTLEMENT' },
      _sum: { driverNetPaise: true },
    }),
    prisma.driverEarningLedgerEntry.aggregate({
      where: { driverProfileId, ...OPEN_CASH_DUES_WHERE },
      _sum: { commissionPaise: true },
    }),
    prisma.driverPayout.aggregate({
      where: { driverProfileId, status: { not: 'FAILED' }, createdAt: created },
      _sum: { cashDuesRecoveredPaise: true },
    }),
  ]);

  const totals = computeStatementTotals(
    groups.map((g) => ({
      entryType: g.entryType,
      status: g.status,
      grossAmountPaise: g._sum.grossAmountPaise ?? 0,
      commissionPaise: g._sum.commissionPaise ?? 0,
      driverNetPaise: g._sum.driverNetPaise ?? 0,
    }))
  );

  return {
    range: { preset: range.preset, from: range.from, to: range.to },
    totals: {
      ...totals,
      pendingSettlementPaise:
        (pendingAgg._sum.driverNetPaise ?? 0) + (feePendingAgg._sum.driverNetPaise ?? 0),
      settledInPeriodPaise: settledAgg._sum.amountPaise ?? 0,
      feeEarningsPaise: feeRows
        .filter((f) => f.status !== 'REVERSED')
        .reduce((acc, f) => acc + f.driverNetPaise, 0),
      cashDuesOutstandingPaise: duesAgg._sum.commissionPaise ?? 0,
      cashDuesRecoveredInPeriodPaise: recoveredAgg._sum.cashDuesRecoveredPaise ?? 0,
    },
    entries: rows.slice(0, STATEMENT_MAX_ENTRIES).map((r) => ({
      id: r.id,
      tripDate: (r.trip.completedAt ?? r.createdAt).toISOString(),
      bookingRef: r.trip.booking.bookingRef,
      paymentMethod: r.payment.provider === 'cash' ? 'CASH' : 'ONLINE',
      entryType: r.entryType,
      grossAmountPaise: r.grossAmountPaise,
      commissionPaise: r.commissionPaise,
      driverNetPaise: r.driverNetPaise,
      status: r.status,
    })),
    entriesTruncated: rows.length > STATEMENT_MAX_ENTRIES,
    fees: feeRows.map((f) => ({
      id: f.id,
      bookingRef: f.booking.bookingRef,
      kind: f.kind,
      feePaise: f.feePaise,
      commissionPaise: f.commissionPaise,
      driverNetPaise: f.driverNetPaise,
      status: f.status,
      createdAt: f.createdAt.toISOString(),
    })),
    payouts: payouts.map((p) => ({
      id: p.id,
      payoutRef: p.payoutRef,
      amountPaise: p.amountPaise,
      status: p.status,
      settledAt: p.settledAt ? p.settledAt.toISOString() : null,
      manualReference: p.manualReference,
      cashDuesRecoveredPaise: p.cashDuesRecoveredPaise,
      createdAt: p.createdAt.toISOString(),
    })),
  };
}
