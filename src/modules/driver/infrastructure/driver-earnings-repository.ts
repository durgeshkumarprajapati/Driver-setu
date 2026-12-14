import { Prisma } from '@/generated/prisma/client';
import { UNPAID_ENTRY_WHERE } from '@/modules/administration/infrastructure/settlement-repository';
import { istPeriodStarts } from '@/modules/driver/domain/period-ranges';
import { getDriverProfileIdForUser } from '@/modules/driver/infrastructure/driver-availability-repository';
import { toMaskedAccount } from '@/modules/payout-workflow/infrastructure/payout-account-repository';
import type { MaskedPayoutAccountDto } from '@/modules/payout-workflow/domain/payout-account';
import { prisma } from '@/shared/database/prisma';

const COMMISSION_KEY = 'pricing.demo.platform_commission_bps';
const COMMERCIAL_COMMISSION_KEY = 'pricing.commercial.platform_commission_bps';

export interface DriverEarningEntryDto {
  id: string;
  tripId: string;
  bookingRef: string;
  paymentId: string;
  paymentRef: string;
  entryType: 'EARNING' | 'REFUND_ADJUSTMENT';
  refundId: string | null;
  parentEntryId: string | null;
  isDemoDerived: boolean;
  pricingSettingKey: string;
  grossAmountPaise: number;
  commissionBpsSnapshot: number;
  commissionPaise: number;
  driverNetPaise: number;
  refundedPaise: number;
  status: 'PENDING_SETTLEMENT' | 'SETTLED' | 'ADJUSTED' | 'CASH_COLLECTED';
  payoutId: string | null;
  note: string | null;
  createdAt: string;
}

export interface DriverEarningsSummaryDto {
  driverProfileId: string;
  totalGrossPaise: number;
  totalCommissionPaise: number;
  totalNetEarningsPaise: number;
  originalEarningsPaise: number;
  refundAdjustmentsPaise: number;
  demoDerivedNetPaise: number;
  commercialNetPaise: number;
  pendingSettlementPaise: number;
  settledPaise: number;
  /** Net share of trips paid in cash: already in the driver's hands, never part of a payout. */
  cashNetPaise: number;
  /**
   * Platform commission on cash trips still owed by the driver (OBD-10 / owner decision 1): cash
   * entries not yet netted against a payout. Recovered dues are no longer counted.
   */
  cashCommissionDuePaise: number;
  refundedPaise: number;
  entryCount: number;
  entries: DriverEarningEntryDto[];
}

export interface DriverPayoutDto {
  id: string;
  payoutRef: string;
  amountPaise: number;
  currency: string;
  status: 'PENDING' | 'PROCESSING' | 'SETTLED' | 'FAILED';
  providerName: string;
  failureReason: string | null;
  settledAt: string | null;
  createdAt: string;
  /** Bank transfer reference (UTR), set when the payout is paid. */
  manualReference: string | null;
  /** Cash-trip commission netted against this payout (already subtracted from amountPaise). */
  cashDuesRecoveredPaise: number;
  /** Cancellation-fee earnings included in this payout. */
  feeNetPaise: number;
  feeCount: number;
}

export interface DriverPayoutHistoryDto {
  driverProfileId: string;
  /** Online earnings + refund adjustments + cancellation fees awaiting settlement. */
  pendingSettlementPaise: number;
  /** Part of pendingSettlementPaise that comes from cancellation fees. */
  feeEarningsPendingPaise: number;
  totalSettledPaise: number;
  cashNetPaise: number;
  /** Cash commission still outstanding (not yet recovered from a payout). */
  cashCommissionDuePaise: number;
  /** Cash commission already netted against payouts that were not failed. */
  cashDuesRecoveredPaise: number;
  /** Masked: never contains the full account number. */
  payoutAccount: MaskedPayoutAccountDto | null;
  payouts: DriverPayoutDto[];
}

/**
 * Records an immutable pre-tax DriverEarningLedgerEntry inside the payment capture transaction.
 * Idempotent on paymentId; does not deduct GST/TDS (pending OBD-03 CA confirmation).
 */
export async function recordDriverEarningLedgerInTx(
  tx: Prisma.TransactionClient,
  input: {
    paymentId: string;
    tripId: string;
    bookingId: string;
    grossAmountPaise: number;
    /** Fare was paid in cash to the driver: record it, but it is never payable by the platform. */
    cashCollected?: boolean;
  }
): Promise<void> {
  const existing = await tx.driverEarningLedgerEntry.findFirst({
    where: { paymentId: input.paymentId, entryType: 'EARNING' },
    select: { id: true },
  });
  if (existing) {
    return;
  }

  const [booking, demoSetting, commercialSetting] = await Promise.all([
    tx.booking.findUnique({
      where: { id: input.bookingId },
      select: { driverProfileId: true },
    }),
    tx.systemSetting.findUnique({
      where: { key: COMMISSION_KEY },
      select: { valueJson: true },
    }),
    tx.systemSetting.findUnique({
      where: { key: COMMERCIAL_COMMISSION_KEY },
      select: { valueJson: true },
    }),
  ]);

  if (!booking) {
    return;
  }

  const commercialJson = commercialSetting?.valueJson as {
    approved?: boolean;
    basisPoints?: number;
  } | null;
  const useCommercial =
    commercialJson?.approved === true &&
    typeof commercialJson.basisPoints === 'number' &&
    Number.isInteger(commercialJson.basisPoints) &&
    commercialJson.basisPoints >= 0 &&
    commercialJson.basisPoints <= 5000;

  const rawDemoBps = (demoSetting?.valueJson as { basisPoints?: number } | null)?.basisPoints;
  const commissionBpsSnapshot = useCommercial
    ? commercialJson!.basisPoints!
    : typeof rawDemoBps === 'number' &&
        Number.isInteger(rawDemoBps) &&
        rawDemoBps >= 0 &&
        rawDemoBps <= 5000
      ? rawDemoBps
      : 1500;

  const isDemoDerived = !useCommercial;
  const pricingSettingKey = useCommercial ? COMMERCIAL_COMMISSION_KEY : COMMISSION_KEY;
  const commissionPaise = Math.floor((input.grossAmountPaise * commissionBpsSnapshot) / 10_000);
  const driverNetPaise = Math.max(0, input.grossAmountPaise - commissionPaise);

  await tx.driverEarningLedgerEntry.create({
    data: {
      driverProfileId: booking.driverProfileId,
      tripId: input.tripId,
      paymentId: input.paymentId,
      entryType: 'EARNING',
      isDemoDerived,
      pricingSettingKey,
      grossAmountPaise: input.grossAmountPaise,
      commissionBpsSnapshot,
      commissionPaise,
      driverNetPaise,
      status: input.cashCollected ? 'CASH_COLLECTED' : 'PENDING_SETTLEMENT',
    },
  });
}

/** Records ledger rows for captured cash payments that predate cash ledger recording. Idempotent. */
async function backfillCashLedgerForDriver(driverProfileId: string): Promise<void> {
  const missing = await prisma.payment.findMany({
    where: {
      provider: 'cash',
      status: 'CAPTURED',
      booking: { driverProfileId },
      earningEntries: { none: { entryType: 'EARNING' } },
    },
    select: { id: true, tripId: true, bookingId: true, amountPaise: true },
    take: 200,
  });
  for (const p of missing) {
    try {
      await prisma.$transaction((tx) =>
        recordDriverEarningLedgerInTx(tx, {
          paymentId: p.id,
          tripId: p.tripId,
          bookingId: p.bookingId,
          grossAmountPaise: p.amountPaise,
          cashCollected: true,
        })
      );
    } catch (err) {
      // A parallel request (the page loads several earnings queries at once) already wrote this
      // entry; the one-earning-per-payment unique index makes that the desired outcome.
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
    }
  }
}

/**
 * Appends an immutable negative REFUND_ADJUSTMENT ledger entry linked to the Refund and original EARNING.
 * Never mutates or deletes the original EARNING row. Idempotent on refundId.
 */
export async function recordRefundAdjustmentInTx(
  tx: Prisma.TransactionClient,
  input: {
    refundId: string;
    paymentId: string;
    tripId: string;
    bookingId: string;
    refundAmountPaise: number;
    reason?: string;
  }
): Promise<void> {
  if (input.refundAmountPaise <= 0) {
    return;
  }

  const existingAdj = await tx.driverEarningLedgerEntry.findUnique({
    where: { refundId: input.refundId },
    select: { id: true },
  });
  if (existingAdj) {
    return;
  }

  const parentEntry = await tx.driverEarningLedgerEntry.findFirst({
    where: { paymentId: input.paymentId, entryType: 'EARNING' },
  });
  if (!parentEntry) {
    return;
  }

  const commissionAbs = Math.floor(
    (input.refundAmountPaise * parentEntry.commissionBpsSnapshot) / 10_000
  );
  const netAbs = Math.max(0, input.refundAmountPaise - commissionAbs);

  await tx.driverEarningLedgerEntry.create({
    data: {
      driverProfileId: parentEntry.driverProfileId,
      tripId: input.tripId,
      paymentId: input.paymentId,
      entryType: 'REFUND_ADJUSTMENT',
      refundId: input.refundId,
      parentEntryId: parentEntry.id,
      isDemoDerived: parentEntry.isDemoDerived,
      pricingSettingKey: parentEntry.pricingSettingKey,
      grossAmountPaise: -input.refundAmountPaise,
      commissionBpsSnapshot: parentEntry.commissionBpsSnapshot,
      commissionPaise: -commissionAbs,
      driverNetPaise: -netAbs,
      status: 'ADJUSTED',
      note: input.reason ?? 'Refund adjustment',
    },
  });
}

export async function getDriverEarningsSummaryRepo(
  driverUserId: string
): Promise<DriverEarningsSummaryDto> {
  const driverProfileId = await getDriverProfileIdForUser(driverUserId);
  await backfillCashLedgerForDriver(driverProfileId);

  const rows = await prisma.driverEarningLedgerEntry.findMany({
    where: { driverProfileId },
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: {
      trip: {
        select: {
          booking: { select: { bookingRef: true } },
        },
      },
      payment: {
        select: {
          paymentRef: true,
          refundedPaise: true,
        },
      },
    },
  });

  let totalGrossPaise = 0;
  let totalCommissionPaise = 0;
  let originalEarningsPaise = 0;
  let refundAdjustmentsPaise = 0;
  let demoDerivedNetPaise = 0;
  let commercialNetPaise = 0;
  let pendingSettlementPaise = 0;
  let settledPaise = 0;
  let cashNetPaise = 0;
  let cashCommissionDuePaise = 0;
  let refundedPaise = 0;

  for (const r of rows) {
    totalGrossPaise += r.grossAmountPaise;
    totalCommissionPaise += r.commissionPaise;
    if (r.entryType === 'EARNING') {
      originalEarningsPaise += r.driverNetPaise;
    } else {
      refundAdjustmentsPaise += r.driverNetPaise;
      refundedPaise += Math.abs(r.grossAmountPaise);
    }
    if (r.isDemoDerived) {
      demoDerivedNetPaise += r.driverNetPaise;
    } else {
      commercialNetPaise += r.driverNetPaise;
    }
    if (
      r.status === 'PENDING_SETTLEMENT' ||
      (r.entryType === 'REFUND_ADJUSTMENT' && r.payoutId === null)
    ) {
      pendingSettlementPaise += r.driverNetPaise;
    } else if (r.status === 'SETTLED') {
      settledPaise += r.driverNetPaise;
    } else if (r.status === 'CASH_COLLECTED') {
      cashNetPaise += r.driverNetPaise;
      if (r.cashDuesRecoveredAt === null) cashCommissionDuePaise += r.commissionPaise;
    }
  }

  const totalNetEarningsPaise = originalEarningsPaise + refundAdjustmentsPaise;
  const feePending = await prisma.bookingCancellationFee.aggregate({
    where: { driverProfileId, status: 'PENDING_SETTLEMENT' },
    _sum: { driverNetPaise: true },
  });
  pendingSettlementPaise =
    Math.max(0, pendingSettlementPaise) + (feePending._sum.driverNetPaise ?? 0);

  return {
    driverProfileId,
    totalGrossPaise,
    totalCommissionPaise,
    totalNetEarningsPaise,
    originalEarningsPaise,
    refundAdjustmentsPaise,
    demoDerivedNetPaise,
    commercialNetPaise,
    pendingSettlementPaise,
    settledPaise,
    cashNetPaise,
    cashCommissionDuePaise,
    refundedPaise,
    entryCount: rows.length,
    entries: rows.map((r) => ({
      id: r.id,
      tripId: r.tripId,
      bookingRef: r.trip.booking.bookingRef,
      paymentId: r.paymentId,
      paymentRef: r.payment.paymentRef,
      entryType: r.entryType,
      refundId: r.refundId,
      parentEntryId: r.parentEntryId,
      isDemoDerived: r.isDemoDerived,
      pricingSettingKey: r.pricingSettingKey,
      grossAmountPaise: r.grossAmountPaise,
      commissionBpsSnapshot: r.commissionBpsSnapshot,
      commissionPaise: r.commissionPaise,
      driverNetPaise: r.driverNetPaise,
      refundedPaise: r.payment.refundedPaise,
      status: r.status,
      payoutId: r.payoutId,
      note: r.note,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export async function listDriverPayoutHistoryRepo(
  driverUserId: string
): Promise<DriverPayoutHistoryDto> {
  const driverProfileId = await getDriverProfileIdForUser(driverUserId);
  await backfillCashLedgerForDriver(driverProfileId);

  const [payouts, pendingAgg, cashAgg, feeAgg, account] = await Promise.all([
    prisma.driverPayout.findMany({
      where: { driverProfileId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { feeEntries: { select: { driverNetPaise: true } } },
    }),
    // Same definition as the admin settlement list and the statement: unpaid online earnings net of
    // refund adjustments (an earlier version summed only PENDING_SETTLEMENT rows and so ignored refunds).
    prisma.driverEarningLedgerEntry.aggregate({
      where: { driverProfileId, ...UNPAID_ENTRY_WHERE },
      _sum: { driverNetPaise: true },
    }),
    prisma.driverEarningLedgerEntry.aggregate({
      where: { driverProfileId, status: 'CASH_COLLECTED' },
      _sum: { driverNetPaise: true },
    }),
    prisma.bookingCancellationFee.aggregate({
      where: { driverProfileId, status: 'PENDING_SETTLEMENT' },
      _sum: { driverNetPaise: true },
    }),
    prisma.driverPayoutAccount.findUnique({
      where: { driverProfileId },
      select: {
        accountHolderName: true,
        accountLast4: true,
        ifsc: true,
        upiId: true,
        updatedAt: true,
      },
    }),
  ]);
  const openDues = await prisma.driverEarningLedgerEntry.aggregate({
    where: { driverProfileId, status: 'CASH_COLLECTED', cashDuesRecoveredAt: null },
    _sum: { commissionPaise: true },
  });

  const totalSettledPaise = payouts
    .filter((p) => p.status === 'SETTLED')
    .reduce((acc, p) => acc + p.amountPaise, 0);
  const cashDuesRecoveredPaise = payouts
    .filter((p) => p.status !== 'FAILED')
    .reduce((acc, p) => acc + p.cashDuesRecoveredPaise, 0);
  const feeEarningsPendingPaise = feeAgg._sum.driverNetPaise ?? 0;

  return {
    driverProfileId,
    pendingSettlementPaise: (pendingAgg._sum.driverNetPaise ?? 0) + feeEarningsPendingPaise,
    feeEarningsPendingPaise,
    totalSettledPaise,
    cashNetPaise: cashAgg._sum.driverNetPaise ?? 0,
    cashCommissionDuePaise: openDues._sum.commissionPaise ?? 0,
    cashDuesRecoveredPaise,
    payoutAccount: account ? toMaskedAccount(account) : null,
    payouts: payouts.map((p) => ({
      id: p.id,
      payoutRef: p.payoutRef,
      amountPaise: p.amountPaise,
      currency: p.currency,
      status: p.status,
      providerName: p.providerName,
      failureReason: p.failureReason,
      settledAt: p.settledAt ? p.settledAt.toISOString() : null,
      createdAt: p.createdAt.toISOString(),
      manualReference: p.manualReference,
      cashDuesRecoveredPaise: p.cashDuesRecoveredPaise,
      feeNetPaise: p.feeEntries.reduce((acc, f) => acc + f.driverNetPaise, 0),
      feeCount: p.feeEntries.length,
    })),
  };
}

export interface DriverPeriodEarningsDto {
  todayPaise: number;
  weekPaise: number;
  monthPaise: number;
  /** Month-to-date gross fare and platform commission behind `monthPaise` (paise). */
  monthGrossPaise: number;
  monthCommissionPaise: number;
  /** True when any entry counted in the month is demo-derived (commission policy is unresolved). */
  includesDemoData: boolean;
}

/**
 * Net driver earnings (earnings + refund adjustments) recorded today / this week / this month,
 * in IST, in integer paise. Aggregated in the database, so it is not limited to the latest rows.
 */
export async function getDriverPeriodEarningsRepo(
  driverUserId: string,
  now: Date = new Date()
): Promise<DriverPeriodEarningsDto> {
  const driverProfileId = await getDriverProfileIdForUser(driverUserId);
  await backfillCashLedgerForDriver(driverProfileId);
  const { dayStart, weekStart, monthStart } = istPeriodStarts(now);

  const sumSince = async (since: Date) =>
    (
      await prisma.driverEarningLedgerEntry.aggregate({
        _sum: { driverNetPaise: true },
        where: { driverProfileId, createdAt: { gte: since } },
      })
    )._sum.driverNetPaise ?? 0;

  const [todayPaise, weekPaise, monthPaise, monthTotals, demoCount] = await Promise.all([
    sumSince(dayStart),
    sumSince(weekStart),
    sumSince(monthStart),
    prisma.driverEarningLedgerEntry.aggregate({
      _sum: { grossAmountPaise: true, commissionPaise: true },
      where: { driverProfileId, createdAt: { gte: monthStart } },
    }),
    prisma.driverEarningLedgerEntry.count({
      where: { driverProfileId, createdAt: { gte: monthStart }, isDemoDerived: true },
    }),
  ]);

  return {
    todayPaise,
    weekPaise,
    monthPaise,
    monthGrossPaise: monthTotals._sum.grossAmountPaise ?? 0,
    monthCommissionPaise: monthTotals._sum.commissionPaise ?? 0,
    includesDemoData: demoCount > 0,
  };
}
