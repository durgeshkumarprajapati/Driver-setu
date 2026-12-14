import { Prisma } from '@/generated/prisma/client';
import type { DateRange } from '@/modules/administration/domain/analytics';
import {
  assertPayoutTransition,
  generatePayoutRef,
  isPayoutStuck,
  sumNetPaise,
  summarizeDiscrepancies,
  type CreatePayoutInput,
  type Discrepancy,
  type MarkPayoutFailedInput,
  type MarkPayoutPaidInput,
  type PayoutStatus,
  type ReconciliationStatus,
} from '@/modules/administration/domain/settlement';
import { getAdminOperationsReconciliationRepo } from '@/modules/administration/infrastructure/admin-repository';
import { dispatchNotification } from '@/modules/notifications';
import { computePayout } from '@/modules/payout-workflow/domain/payout-calc';
import { prisma } from '@/shared/database/prisma';
import { ConflictError, NotFoundError } from '@/shared/errors';
import { logger } from '@/shared/logger';
import { formatInrFromPaise } from '@/shared/utils/format';

/**
 * Ledger rows that still represent money the platform owes the driver: online earnings awaiting
 * settlement and refund adjustments (stored as negative rows with status ADJUSTED) on online trips.
 * Cash trips never enter a payout.
 */
export const UNPAID_ENTRY_WHERE: Prisma.DriverEarningLedgerEntryWhereInput = {
  OR: [{ status: 'PENDING_SETTLEMENT' }, { entryType: 'REFUND_ADJUSTMENT', status: 'ADJUSTED' }],
  NOT: { parentEntry: { is: { status: 'CASH_COLLECTED' } } },
};

/** Unpaid and not yet bundled into any payout. */
export const BATCHABLE_ENTRY_WHERE: Prisma.DriverEarningLedgerEntryWhereInput = {
  ...UNPAID_ENTRY_WHERE,
  payoutId: null,
};

/** Cash-trip commission the driver still owes the platform: not yet netted against any payout. */
export const OPEN_CASH_DUES_WHERE: Prisma.DriverEarningLedgerEntryWhereInput = {
  status: 'CASH_COLLECTED',
  cashDuesRecoveredAt: null,
};

/** Cancellation / no-show fees owed to the driver that are not yet bundled into a payout. */
export const BATCHABLE_FEE_WHERE: Prisma.BookingCancellationFeeWhereInput = {
  status: 'PENDING_SETTLEMENT',
  payoutId: null,
};

export interface SettlementDriverRowDto {
  driverProfileId: string;
  name: string;
  mobile: string | null;
  /** Online net (earnings + refund adjustments) not yet in a payout. Cancellation fees are separate. */
  pendingNetPaise: number;
  pendingEntryCount: number;
  oldestPendingAt: string | null;
  /** Cancellation-fee earnings not yet in a payout. */
  feeNetPaise: number;
  feeEntryCount: number;
  /** Cash commission still outstanding (after recovery in earlier payouts). */
  cashCommissionDuePaise: number;
  /** What a payout created now would net against the dues (whole entries, oldest first). */
  cashDuesRecoveredPreviewPaise: number;
  /** What a payout created now would transfer: online + fees - recovered dues. */
  payoutPreviewPaise: number;
  hasPayoutAccount: boolean;
  accountLast4: string | null;
  openPayout: { id: string; payoutRef: string; status: PayoutStatus; amountPaise: number } | null;
}

export interface PayoutDto {
  id: string;
  payoutRef: string;
  driverProfileId: string;
  driverName: string;
  amountPaise: number;
  status: PayoutStatus;
  providerName: string;
  manualReference: string | null;
  notes: string | null;
  failureReason: string | null;
  entryCount: number;
  /** Cancellation fees included in the amount. */
  feeEntryCount: number;
  feeNetPaise: number;
  /** Cash commission netted against this payout (already subtracted from amountPaise). */
  cashDuesRecoveredPaise: number;
  settledAt: string | null;
  createdAt: string;
  isStuck: boolean;
}

type PayoutRow = Prisma.DriverPayoutGetPayload<{
  include: {
    driverProfile: { select: { displayName: true; user: { select: { fullName: true } } } };
    _count: { select: { ledgerEntries: true } };
    feeEntries: { select: { driverNetPaise: true } };
  };
}>;

const PAYOUT_INCLUDE = {
  driverProfile: { select: { displayName: true, user: { select: { fullName: true } } } },
  _count: { select: { ledgerEntries: true } },
  feeEntries: { select: { driverNetPaise: true } },
} satisfies Prisma.DriverPayoutInclude;

function toPayoutDto(p: PayoutRow, now = new Date()): PayoutDto {
  return {
    id: p.id,
    payoutRef: p.payoutRef,
    driverProfileId: p.driverProfileId,
    driverName: p.driverProfile.displayName ?? p.driverProfile.user.fullName,
    amountPaise: p.amountPaise,
    status: p.status,
    providerName: p.providerName,
    manualReference: p.manualReference,
    notes: p.notes,
    failureReason: p.failureReason,
    entryCount: p._count.ledgerEntries,
    feeEntryCount: p.feeEntries.length,
    feeNetPaise: p.feeEntries.reduce((acc, f) => acc + f.driverNetPaise, 0),
    cashDuesRecoveredPaise: p.cashDuesRecoveredPaise,
    settledAt: p.settledAt ? p.settledAt.toISOString() : null,
    createdAt: p.createdAt.toISOString(),
    isStuck: isPayoutStuck(p, now),
  };
}

export async function listSettlementDriversRepo(): Promise<SettlementDriverRowDto[]> {
  const [pendingGroups, feeGroups, cashDues, openPayouts] = await Promise.all([
    prisma.driverEarningLedgerEntry.groupBy({
      by: ['driverProfileId'],
      where: BATCHABLE_ENTRY_WHERE,
      _sum: { driverNetPaise: true },
      _count: { _all: true },
      _min: { createdAt: true },
    }),
    prisma.bookingCancellationFee.groupBy({
      by: ['driverProfileId'],
      where: BATCHABLE_FEE_WHERE,
      _sum: { driverNetPaise: true },
      _count: { _all: true },
    }),
    prisma.driverEarningLedgerEntry.findMany({
      where: OPEN_CASH_DUES_WHERE,
      select: { id: true, driverProfileId: true, commissionPaise: true, createdAt: true },
    }),
    prisma.driverPayout.findMany({
      where: { status: { in: ['PENDING', 'PROCESSING'] } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, payoutRef: true, status: true, amountPaise: true, driverProfileId: true },
    }),
  ]);

  const ids = [
    ...new Set([
      ...pendingGroups.map((g) => g.driverProfileId),
      ...feeGroups.map((g) => g.driverProfileId),
      ...cashDues.map((g) => g.driverProfileId),
      ...openPayouts.map((p) => p.driverProfileId),
    ]),
  ];
  const [profiles, accounts] = await Promise.all([
    prisma.driverProfile.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        displayName: true,
        user: { select: { fullName: true, normalizedMobile: true } },
      },
    }),
    prisma.driverPayoutAccount.findMany({
      where: { driverProfileId: { in: ids } },
      select: { driverProfileId: true, accountLast4: true },
    }),
  ]);

  const pending = new Map(pendingGroups.map((g) => [g.driverProfileId, g]));
  const fees = new Map(feeGroups.map((g) => [g.driverProfileId, g]));
  const accountBy = new Map(accounts.map((a) => [a.driverProfileId, a.accountLast4]));
  const duesBy = new Map<string, { id: string; commissionPaise: number; createdAt: Date }[]>();
  for (const d of cashDues) {
    const list = duesBy.get(d.driverProfileId) ?? [];
    list.push(d);
    duesBy.set(d.driverProfileId, list);
  }
  const open = new Map<string, (typeof openPayouts)[number]>();
  for (const p of openPayouts) if (!open.has(p.driverProfileId)) open.set(p.driverProfileId, p);

  return profiles
    .map((p): SettlementDriverRowDto => {
      const pend = pending.get(p.id);
      const fee = fees.get(p.id);
      const op = open.get(p.id);
      const dues = duesBy.get(p.id) ?? [];
      const onlineNetPaise = pend?._sum.driverNetPaise ?? 0;
      const feeNetPaise = fee?._sum.driverNetPaise ?? 0;
      const calc = computePayout({ onlineNetPaise, feeNetPaise, cashDues: dues });
      const hasItems = (pend?._count._all ?? 0) + (fee?._count._all ?? 0) > 0;
      return {
        driverProfileId: p.id,
        name: p.displayName ?? p.user.fullName,
        mobile: p.user.normalizedMobile,
        pendingNetPaise: onlineNetPaise,
        pendingEntryCount: pend?._count._all ?? 0,
        oldestPendingAt: pend?._min.createdAt ? pend._min.createdAt.toISOString() : null,
        feeNetPaise,
        feeEntryCount: fee?._count._all ?? 0,
        cashCommissionDuePaise: dues.reduce((acc, d) => acc + d.commissionPaise, 0),
        cashDuesRecoveredPreviewPaise: hasItems ? calc.cashDuesRecoveredPaise : 0,
        payoutPreviewPaise: hasItems && calc.payable ? calc.amountPaise : 0,
        hasPayoutAccount: accountBy.has(p.id),
        accountLast4: accountBy.get(p.id) ?? null,
        openPayout: op
          ? { id: op.id, payoutRef: op.payoutRef, status: op.status, amountPaise: op.amountPaise }
          : null,
      };
    })
    .sort(
      (a, b) =>
        b.payoutPreviewPaise - a.payoutPreviewPaise ||
        b.pendingNetPaise - a.pendingNetPaise ||
        a.name.localeCompare(b.name)
    );
}

export async function listPayoutsRepo(
  filter: { status?: PayoutStatus; take?: number } = {}
): Promise<PayoutDto[]> {
  const rows = await prisma.driverPayout.findMany({
    where: filter.status ? { status: filter.status } : {},
    orderBy: { createdAt: 'desc' },
    take: Math.min(filter.take ?? 100, 500),
    include: PAYOUT_INCLUDE,
  });
  const now = new Date();
  return rows.map((r) => toPayoutDto(r, now));
}

async function writeAudit(
  tx: Prisma.TransactionClient,
  adminUserId: string,
  action: string,
  payoutId: string,
  metadata: Record<string, string | number | null>
) {
  await tx.adminAuditLog.create({
    data: {
      adminUserId,
      action,
      targetType: 'DRIVER_PAYOUT',
      targetId: payoutId,
      metadataJson: metadata,
    },
  });
}

async function notifyPayoutCreated(
  recipientUserId: string,
  payoutId: string,
  payout: { payoutRef: string; amountPaise: number }
) {
  try {
    await dispatchNotification({
      recipientUserId,
      category: 'PAYMENT',
      eventKey: 'payout.created',
      idempotencyKey: `payout.created:${payoutId}`,
      titleKey: 'notifications.events.payoutCreatedTitle',
      bodyKey: 'notifications.events.payoutCreatedBody',
      params: { payoutRef: payout.payoutRef, amount: formatInrFromPaise(payout.amountPaise) },
      actionUrl: '/driver/payouts',
      requestedChannels: ['IN_APP', 'PUSH'],
    });
  } catch (err) {
    // The payout is already recorded; a notification problem must not undo or fail it.
    logger.error('Failed to notify driver about created payout', {
      payoutId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function createPayoutRepo(
  adminUserId: string,
  input: CreatePayoutInput
): Promise<{ payout: PayoutDto; replayed: boolean }> {
  const loadDto = async (id: string) =>
    toPayoutDto(
      await prisma.driverPayout.findUniqueOrThrow({ where: { id }, include: PAYOUT_INCLUDE })
    );

  const replay = async () => {
    const existing = await prisma.driverPayout.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      select: { id: true, driverProfileId: true },
    });
    if (!existing) return null;
    if (existing.driverProfileId !== input.driverProfileId) {
      throw new ConflictError('Idempotency key was already used for a different driver');
    }
    return { payout: await loadDto(existing.id), replayed: true };
  };

  const replayed = await replay();
  if (replayed) return replayed;

  const driver = await prisma.driverProfile.findUnique({
    where: { id: input.driverProfileId },
    select: { id: true, userId: true },
  });
  if (!driver) throw new NotFoundError('Driver not found');

  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const createdId = await prisma.$transaction(async (tx) => {
        // Serialise payout creation per driver: a concurrent request waits here, then re-reads the
        // entries and finds them already batched.
        await tx.$queryRaw`SELECT id FROM "DriverProfile" WHERE id = ${input.driverProfileId} FOR UPDATE`;

        const dup = await tx.driverPayout.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          select: { id: true, driverProfileId: true },
        });
        if (dup) {
          if (dup.driverProfileId !== input.driverProfileId) {
            throw new ConflictError('Idempotency key was already used for a different driver');
          }
          return { id: dup.id, replayed: true, notify: null };
        }

        // Money must never be assigned to a payout that cannot be transferred: the admin must not have
        // to chase bank details after the fact.
        const account = await tx.driverPayoutAccount.findUnique({
          where: { driverProfileId: input.driverProfileId },
          select: { id: true },
        });
        if (!account) {
          throw new ConflictError(
            'This driver has not added payout account details yet; a payout cannot be created until they do'
          );
        }

        const [entries, fees, cashDues] = await Promise.all([
          tx.driverEarningLedgerEntry.findMany({
            where: { driverProfileId: input.driverProfileId, ...BATCHABLE_ENTRY_WHERE },
            select: { id: true, driverNetPaise: true },
          }),
          tx.bookingCancellationFee.findMany({
            where: { driverProfileId: input.driverProfileId, ...BATCHABLE_FEE_WHERE },
            select: { id: true, driverNetPaise: true },
          }),
          tx.driverEarningLedgerEntry.findMany({
            where: { driverProfileId: input.driverProfileId, ...OPEN_CASH_DUES_WHERE },
            select: { id: true, commissionPaise: true, createdAt: true },
          }),
        ]);
        const calc = computePayout({
          onlineNetPaise: sumNetPaise(entries),
          feeNetPaise: sumNetPaise(fees),
          cashDues,
        });
        const amountPaise = calc.amountPaise;
        if ((entries.length === 0 && fees.length === 0) || !calc.payable) {
          // Nothing is written: outstanding cash dues stay outstanding and carry over.
          throw new ConflictError(
            'Nothing to pay: there is no positive pending settlement balance after cash commission recovery'
          );
        }

        const payout = await tx.driverPayout.create({
          data: {
            payoutRef: generatePayoutRef(),
            driverProfileId: input.driverProfileId,
            amountPaise,
            cashDuesRecoveredPaise: calc.cashDuesRecoveredPaise,
            status: 'PROCESSING',
            idempotencyKey: input.idempotencyKey,
            providerName: 'manual',
            initiatedByAdminId: adminUserId,
          },
          select: { id: true, payoutRef: true },
        });

        const ids = entries.map((e) => e.id);
        const linked = await tx.driverEarningLedgerEntry.updateMany({
          where: { id: { in: ids }, payoutId: null },
          data: { payoutId: payout.id },
        });
        const feeIds = fees.map((f) => f.id);
        const linkedFees = await tx.bookingCancellationFee.updateMany({
          where: { id: { in: feeIds }, payoutId: null, status: 'PENDING_SETTLEMENT' },
          data: { payoutId: payout.id },
        });
        const recovered = await tx.driverEarningLedgerEntry.updateMany({
          where: { id: { in: calc.recoveredIds }, ...OPEN_CASH_DUES_WHERE },
          data: { cashDuesRecoveredAt: new Date(), cashDuesPayoutId: payout.id },
        });
        if (
          linked.count !== ids.length ||
          linkedFees.count !== feeIds.length ||
          recovered.count !== calc.recoveredIds.length
        ) {
          // Another writer took a row between the read and the update: abort, nothing is half-batched.
          throw new ConflictError('Ledger entries changed while creating the payout; please retry');
        }

        await writeAudit(tx, adminUserId, 'SETTLEMENT_PAYOUT_CREATED', payout.id, {
          payoutRef: payout.payoutRef,
          driverProfileId: input.driverProfileId,
          amountPaise,
          onlineNetPaise: calc.onlineNetPaise,
          feeNetPaise: calc.feeNetPaise,
          cashDuesRecoveredPaise: calc.cashDuesRecoveredPaise,
          cashDuesCarriedOverPaise: calc.cashDuesCarriedOverPaise,
          entryCount: ids.length,
          feeCount: feeIds.length,
          recoveredDueCount: calc.recoveredIds.length,
        });
        return {
          id: payout.id,
          replayed: false,
          notify: { payoutRef: payout.payoutRef, amountPaise },
        };
      });
      if (createdId.notify) {
        await notifyPayoutCreated(driver.userId, createdId.id, createdId.notify);
      }
      return { payout: await loadDto(createdId.id), replayed: createdId.replayed };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const again = await replay();
        if (again) return again;
        continue; // payoutRef collision: regenerate
      }
      throw err;
    }
  }
  throw new ConflictError('Could not allocate a unique payout reference; please retry');
}

async function lockPayout(tx: Prisma.TransactionClient, payoutId: string) {
  await tx.$queryRaw`SELECT id FROM "DriverPayout" WHERE id = ${payoutId} FOR UPDATE`;
  const payout = await tx.driverPayout.findUnique({
    where: { id: payoutId },
    include: { driverProfile: { select: { userId: true } } },
  });
  if (!payout) throw new NotFoundError('Payout not found');
  return payout;
}

export async function markPayoutPaidRepo(
  adminUserId: string,
  payoutId: string,
  input: MarkPayoutPaidInput
): Promise<PayoutDto> {
  const result = await prisma.$transaction(async (tx) => {
    const payout = await lockPayout(tx, payoutId);
    assertPayoutTransition(payout.status, 'SETTLED');

    const clash = await tx.driverPayout.findFirst({
      where: {
        id: { not: payoutId },
        status: 'SETTLED',
        manualReference: { equals: input.manualReference, mode: 'insensitive' },
      },
      select: { payoutRef: true },
    });
    if (clash) {
      throw new ConflictError(`Bank reference was already used for payout ${clash.payoutRef}`);
    }

    await tx.driverPayout.update({
      where: { id: payoutId },
      data: {
        status: 'SETTLED',
        settledAt: new Date(),
        manualReference: input.manualReference,
        notes: input.notes ?? null,
        failureReason: null,
      },
    });
    const settledEntries = await tx.driverEarningLedgerEntry.updateMany({
      where: { payoutId },
      data: { status: 'SETTLED' },
    });
    // Fees reversed while the payout was in flight stay REVERSED (reconciliation flags the payout).
    const settledFees = await tx.bookingCancellationFee.updateMany({
      where: { payoutId, status: 'PENDING_SETTLEMENT' },
      data: { status: 'SETTLED' },
    });
    // Recovered cash dues stay recovered: the commission was paid by netting it against this payout.
    await writeAudit(tx, adminUserId, 'SETTLEMENT_PAYOUT_MARKED_PAID', payoutId, {
      payoutRef: payout.payoutRef,
      amountPaise: payout.amountPaise,
      manualReference: input.manualReference,
      entryCount: settledEntries.count,
      feeCount: settledFees.count,
      cashDuesRecoveredPaise: payout.cashDuesRecoveredPaise,
    });
    return payout;
  });

  try {
    await dispatchNotification({
      recipientUserId: result.driverProfile.userId,
      category: 'PAYMENT',
      eventKey: 'payout.settled',
      idempotencyKey: `payout.settled:${payoutId}`,
      titleKey: 'notifications.events.payoutSettledTitle',
      bodyKey: 'notifications.events.payoutSettledBody',
      params: {
        payoutRef: result.payoutRef,
        amount: formatInrFromPaise(result.amountPaise),
        reference: input.manualReference,
      },
      actionUrl: '/driver/payouts',
      requestedChannels: ['IN_APP', 'PUSH'],
    });
  } catch (err) {
    // The payout is already recorded as paid; a notification problem must not roll that back.
    logger.error('Failed to notify driver about settled payout', {
      payoutId,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  return toPayoutDto(
    await prisma.driverPayout.findUniqueOrThrow({
      where: { id: payoutId },
      include: PAYOUT_INCLUDE,
    })
  );
}

export async function markPayoutFailedRepo(
  adminUserId: string,
  payoutId: string,
  input: MarkPayoutFailedInput
): Promise<PayoutDto> {
  await prisma.$transaction(async (tx) => {
    const payout = await lockPayout(tx, payoutId);
    assertPayoutTransition(payout.status, 'FAILED');

    await tx.driverPayout.update({
      where: { id: payoutId },
      data: { status: 'FAILED', failureReason: input.reason },
    });
    // Entries keep their status (PENDING_SETTLEMENT / ADJUSTED); only the link is removed so the
    // next payout can pick them up again.
    const released = await tx.driverEarningLedgerEntry.updateMany({
      where: { payoutId },
      data: { payoutId: null },
    });
    const releasedFees = await tx.bookingCancellationFee.updateMany({
      where: { payoutId },
      data: { payoutId: null },
    });
    // Undo the cash-commission recovery in the same transaction: the driver was not paid, so the
    // dues are owed again and the next payout may recover them.
    const undone = await tx.driverEarningLedgerEntry.updateMany({
      where: { cashDuesPayoutId: payoutId },
      data: { cashDuesRecoveredAt: null, cashDuesPayoutId: null },
    });
    await tx.driverPayout.update({ where: { id: payoutId }, data: { cashDuesRecoveredPaise: 0 } });
    await writeAudit(tx, adminUserId, 'SETTLEMENT_PAYOUT_MARKED_FAILED', payoutId, {
      payoutRef: payout.payoutRef,
      amountPaise: payout.amountPaise,
      reason: input.reason,
      releasedEntryCount: released.count,
      releasedFeeCount: releasedFees.count,
      cashDuesUndoneCount: undone.count,
      cashDuesUndonePaise: payout.cashDuesRecoveredPaise,
    });
  });
  return toPayoutDto(
    await prisma.driverPayout.findUniqueOrThrow({
      where: { id: payoutId },
      include: PAYOUT_INCLUDE,
    })
  );
}

export interface ReconciliationReportDto extends ReconciliationStatus {
  range: { from: string; to: string };
  totals: {
    capturedPaymentsPaise: number;
    capturedPaymentsCount: number;
    ledgerGrossPaise: number;
    ledgerEarningCount: number;
    refundedPaise: number;
    adjustmentsGrossPaise: number;
  };
  discrepancies: Discrepancy[];
  truncated: boolean;
  /** Existing all-time operations summary (admin:operations:reconciliation), reused as context. */
  operationsSummary: Awaited<ReturnType<typeof getAdminOperationsReconciliationRepo>>;
  generatedAt: string;
}

const MAX_DISCREPANCIES = 500;
const CAPTURED_STATUSES = ['CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED', 'REFUND_PENDING'] as const;

export async function getReconciliationReportRepo(
  range: DateRange,
  now: Date = new Date()
): Promise<ReconciliationReportDto> {
  const inRange = { gte: range.start, lt: range.endExclusive };
  const items: Discrepancy[] = [];

  const [
    payments,
    ledgerWithBadPayment,
    refunds,
    prepayments,
    openPayouts,
    payoutsInRange,
    ops,
    feeRows,
    failedWithRecovery,
    recoveryPayouts,
    strayRecoveryEntries,
  ] = await Promise.all([
    prisma.payment.findMany({
      where: { status: { in: [...CAPTURED_STATUSES] }, capturedAt: inRange },
      take: 5000,
      select: {
        id: true,
        paymentRef: true,
        amountPaise: true,
        booking: { select: { bookingRef: true } },
        refunds: { where: { status: 'PROCESSED' }, select: { id: true, amountPaise: true } },
        earningEntries: {
          select: {
            id: true,
            entryType: true,
            grossAmountPaise: true,
            commissionPaise: true,
            driverNetPaise: true,
            refundId: true,
          },
        },
      },
    }),
    prisma.driverEarningLedgerEntry.findMany({
      where: {
        entryType: 'EARNING',
        createdAt: inRange,
        payment: { status: { notIn: [...CAPTURED_STATUSES] } },
      },
      take: 500,
      select: { id: true, paymentId: true, payment: { select: { paymentRef: true } } },
    }),
    prisma.refund.findMany({
      where: { status: 'PROCESSED', createdAt: inRange, earningAdjustment: { is: null } },
      take: 500,
      select: {
        id: true,
        amountPaise: true,
        paymentId: true,
        payment: {
          select: {
            paymentRef: true,
            earningEntries: { where: { entryType: 'EARNING' }, select: { id: true }, take: 1 },
          },
        },
      },
    }),
    prisma.bookingPrepayment.findMany({
      where: {
        status: 'CAPTURED',
        capturedAt: inRange,
        booking: { status: { in: ['CANCELLED', 'REJECTED'] } },
      },
      take: 500,
      select: { id: true, amountPaise: true, booking: { select: { bookingRef: true } } },
    }),
    prisma.driverPayout.findMany({
      where: {
        status: { in: ['PENDING', 'PROCESSING'] },
        createdAt: { lt: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000) },
      },
      take: 500,
      select: { id: true, payoutRef: true, status: true, createdAt: true, amountPaise: true },
    }),
    prisma.driverPayout.findMany({
      where: { status: { in: ['PROCESSING', 'SETTLED'] }, createdAt: inRange },
      take: 1000,
      select: { id: true, payoutRef: true, amountPaise: true, cashDuesRecoveredPaise: true },
    }),
    getAdminOperationsReconciliationRepo(),
    // A cancellation fee must be backed by money actually retained from the customer's prepayment.
    prisma.bookingCancellationFee.findMany({
      where: { createdAt: inRange, status: { not: 'REVERSED' } },
      take: 1000,
      select: {
        id: true,
        feePaise: true,
        booking: {
          select: {
            bookingRef: true,
            prepayment: { select: { id: true, retainedFeePaise: true } },
          },
        },
      },
    }),
    // A failed payout must hold no recovered dues: the recovery is undone when it fails.
    prisma.driverPayout.findMany({
      where: {
        status: 'FAILED',
        OR: [{ cashDuesRecoveredPaise: { gt: 0 } }, { cashDuesEntries: { some: {} } }],
      },
      take: 500,
      select: {
        id: true,
        payoutRef: true,
        cashDuesRecoveredPaise: true,
        cashDuesEntries: { select: { commissionPaise: true } },
      },
    }),
    prisma.driverPayout.findMany({
      where: {
        status: { in: ['PENDING', 'PROCESSING', 'SETTLED'] },
        OR: [{ cashDuesRecoveredPaise: { gt: 0 } }, { cashDuesEntries: { some: {} } }],
      },
      take: 2000,
      select: {
        id: true,
        payoutRef: true,
        cashDuesRecoveredPaise: true,
        cashDuesEntries: { select: { commissionPaise: true } },
      },
    }),
    prisma.driverEarningLedgerEntry.findMany({
      where: {
        OR: [
          { cashDuesRecoveredAt: { not: null }, cashDuesPayoutId: null },
          { cashDuesRecoveredAt: null, cashDuesPayoutId: { not: null } },
        ],
      },
      take: 500,
      select: { id: true, commissionPaise: true },
    }),
  ]);

  // 1 & 4 & 5: payment-level checks
  const flaggedMissingAdjustment = new Set(refunds.map((r) => r.paymentId));
  let capturedPaymentsPaise = 0;
  let ledgerGrossPaise = 0;
  let ledgerEarningCount = 0;
  let refundedPaise = 0;
  let adjustmentsGrossPaise = 0;
  for (const p of payments) {
    capturedPaymentsPaise += p.amountPaise;
    const earnings = p.earningEntries.filter((e) => e.entryType === 'EARNING');
    const adjustments = p.earningEntries.filter((e) => e.entryType === 'REFUND_ADJUSTMENT');
    const earningGross = earnings.reduce((a, e) => a + e.grossAmountPaise, 0);
    const adjustmentGross = adjustments.reduce((a, e) => a + e.grossAmountPaise, 0);
    const processedRefunds = p.refunds.reduce((a, r) => a + r.amountPaise, 0);
    ledgerGrossPaise += earningGross;
    ledgerEarningCount += earnings.length;
    refundedPaise += processedRefunds;
    adjustmentsGrossPaise += adjustmentGross;

    const refs = { paymentId: p.id, paymentRef: p.paymentRef, bookingRef: p.booking.bookingRef };
    if (earnings.length === 0) {
      items.push({
        type: 'PAYMENT_WITHOUT_LEDGER',
        refs,
        expectedPaise: p.amountPaise,
        actualPaise: 0,
      });
    } else if (earningGross !== p.amountPaise) {
      items.push({
        type: 'LEDGER_AMOUNT_MISMATCH',
        refs,
        expectedPaise: p.amountPaise,
        actualPaise: earningGross,
      });
    }
    if (
      earnings.length > 0 &&
      !flaggedMissingAdjustment.has(p.id) &&
      adjustmentGross !== -processedRefunds
    ) {
      items.push({
        type: 'ADJUSTMENT_AMOUNT_MISMATCH',
        refs,
        expectedPaise: -processedRefunds,
        actualPaise: adjustmentGross,
      });
    }
    for (const e of p.earningEntries) {
      if (e.commissionPaise + e.driverNetPaise !== e.grossAmountPaise) {
        items.push({
          type: 'ENTRY_SPLIT_MISMATCH',
          refs: { ...refs, entryId: e.id },
          expectedPaise: e.grossAmountPaise,
          actualPaise: e.commissionPaise + e.driverNetPaise,
        });
      }
    }
  }

  for (const e of ledgerWithBadPayment) {
    items.push({
      type: 'LEDGER_WITHOUT_CAPTURED_PAYMENT',
      refs: { entryId: e.id, paymentId: e.paymentId, paymentRef: e.payment.paymentRef },
    });
  }
  for (const r of refunds) {
    items.push({
      type: 'REFUND_WITHOUT_ADJUSTMENT',
      refs: { refundId: r.id, paymentId: r.paymentId, paymentRef: r.payment.paymentRef },
      expectedPaise: r.amountPaise,
      actualPaise: 0,
    });
  }
  for (const pp of prepayments) {
    items.push({
      type: 'PREPAYMENT_NOT_REFUNDED',
      refs: { prepaymentId: pp.id, bookingRef: pp.booking.bookingRef },
      expectedPaise: 0,
      actualPaise: pp.amountPaise,
    });
  }
  for (const po of openPayouts) {
    items.push({
      type: 'PAYOUT_STUCK',
      refs: { payoutId: po.id, payoutRef: po.payoutRef },
      actualPaise: po.amountPaise,
    });
  }

  if (payoutsInRange.length > 0) {
    const ids = payoutsInRange.map((p) => p.id);
    const [sums, feeSums] = await Promise.all([
      prisma.driverEarningLedgerEntry.groupBy({
        by: ['payoutId'],
        where: { payoutId: { in: ids } },
        _sum: { driverNetPaise: true },
      }),
      // A fee reversed after it was bundled no longer counts: the payout then disagrees with its parts.
      prisma.bookingCancellationFee.groupBy({
        by: ['payoutId'],
        where: { payoutId: { in: ids }, status: { not: 'REVERSED' } },
        _sum: { driverNetPaise: true },
      }),
    ]);
    const sumBy = new Map(sums.map((s) => [s.payoutId, s._sum.driverNetPaise ?? 0]));
    const feeBy = new Map(feeSums.map((s) => [s.payoutId, s._sum.driverNetPaise ?? 0]));
    for (const po of payoutsInRange) {
      // payout formula: amount = online net + cancellation fees - recovered cash dues
      const expected =
        (sumBy.get(po.id) ?? 0) + (feeBy.get(po.id) ?? 0) - po.cashDuesRecoveredPaise;
      if (expected !== po.amountPaise) {
        items.push({
          type: 'PAYOUT_AMOUNT_MISMATCH',
          refs: { payoutId: po.id, payoutRef: po.payoutRef },
          expectedPaise: po.amountPaise,
          actualPaise: expected,
        });
      }
    }
  }

  for (const f of feeRows) {
    const retained = f.booking.prepayment?.retainedFeePaise ?? 0;
    if (!f.booking.prepayment || retained !== f.feePaise) {
      items.push({
        type: 'FEE_WITHOUT_RETAINED_FEE',
        refs: {
          entryId: f.id,
          bookingRef: f.booking.bookingRef,
          ...(f.booking.prepayment ? { prepaymentId: f.booking.prepayment.id } : {}),
        },
        expectedPaise: f.feePaise,
        actualPaise: retained,
      });
    }
  }
  for (const po of failedWithRecovery) {
    items.push({
      type: 'RECOVERED_DUES_ON_FAILED_PAYOUT',
      refs: { payoutId: po.id, payoutRef: po.payoutRef },
      expectedPaise: 0,
      actualPaise: Math.max(
        po.cashDuesRecoveredPaise,
        po.cashDuesEntries.reduce((a, e) => a + e.commissionPaise, 0)
      ),
    });
  }
  for (const po of recoveryPayouts) {
    const entriesPaise = po.cashDuesEntries.reduce((a, e) => a + e.commissionPaise, 0);
    if (entriesPaise !== po.cashDuesRecoveredPaise) {
      items.push({
        type: 'CASH_DUES_RECOVERED_TWICE',
        refs: { payoutId: po.id, payoutRef: po.payoutRef },
        expectedPaise: po.cashDuesRecoveredPaise,
        actualPaise: entriesPaise,
      });
    }
  }
  for (const e of strayRecoveryEntries) {
    items.push({
      type: 'CASH_DUES_RECOVERED_TWICE',
      refs: { entryId: e.id },
      actualPaise: e.commissionPaise,
    });
  }

  const summary = summarizeDiscrepancies(items);
  return {
    ...summary,
    range: { from: range.from, to: range.to },
    totals: {
      capturedPaymentsPaise,
      capturedPaymentsCount: payments.length,
      ledgerGrossPaise,
      ledgerEarningCount,
      refundedPaise,
      adjustmentsGrossPaise,
    },
    discrepancies: items.slice(0, MAX_DISCREPANCIES),
    truncated: items.length > MAX_DISCREPANCIES,
    operationsSummary: ops,
    generatedAt: now.toISOString(),
  };
}
