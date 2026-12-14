import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createDriverPayout,
  listDriverPayouts,
  listSettlementDrivers,
  markDriverPayoutFailed,
  markDriverPayoutPaid,
} from '@/modules/administration/application/settlement-service';
import { parseStatementRange } from '@/modules/driver/domain/statement';
import { getDriverStatementRepo } from '@/modules/driver/infrastructure/driver-statement-repository';
import { assertPermission, type AuthSession } from '@/shared/auth';
import { prisma } from '@/shared/database/prisma';
import { ConflictError, ForbiddenError, NotFoundError } from '@/shared/errors';
import {
  cleanupByMobiles,
  createCompletedTrip,
  createDriver,
  createPayoutAccount,
  createRefundWithAdjustment,
  createUser,
} from './settlement-fixtures';

const MOBILES = ['+919901050011', '+919901050012', '+919901050013', '+919901050014'];

describe('driver settlements & payouts (PostgreSQL)', () => {
  beforeEach(async () => {
    await cleanupByMobiles(MOBILES);
  });
  afterAll(async () => {
    await cleanupByMobiles(MOBILES);
  });

  /**
   * Driver with: online trip 100000 (net 85000), online trip 40000 (net 34000),
   * a refund of 20000 on the first (adjustment net -17000) and a cash trip 60000 (commission 9000).
   * Online net = 85000 + 34000 - 17000 = 102000. Cash dues (commission) = 9000, recovered from the
   * payout (owner decision 1), so the payout amount is 102000 - 9000 = 93000.
   * The driver has a payout account: a payout cannot be created without one.
   */
  async function seedDriverWithEarnings(driverMobile = MOBILES[1]!) {
    const cust = await createUser(MOBILES[0]!, 'CUSTOMER', 'Settle Customer');
    const drv = await createDriver(driverMobile, 'Settle Driver');
    await createPayoutAccount(drv.profileId);
    const at = new Date();
    const a = await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      at,
      method: 'online',
      amountPaise: 100_000,
      paymentStatus: 'PARTIALLY_REFUNDED',
      refundedPaise: 20_000,
    });
    const b = await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      at,
      method: 'online',
      amountPaise: 40_000,
    });
    const cash = await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      at,
      method: 'cash',
      amountPaise: 60_000,
    });
    const adj = await createRefundWithAdjustment({
      paymentId: a.paymentId,
      tripId: a.tripId,
      parentEntryId: a.entryId!,
      driverProfileId: drv.profileId,
      amountPaise: 20_000,
      at,
    });
    return { cust, drv, a, b, cash, adj, entryIds: [a.entryId!, b.entryId!, adj.adjustmentId!] };
  }

  async function admin() {
    return createUser(MOBILES[3]!, 'ADMIN', 'Settle Admin');
  }

  it('lists pending settlement per driver including the negative adjustment and cash due', async () => {
    const s = await seedDriverWithEarnings();
    const rows = await listSettlementDrivers();
    const row = rows.find((r) => r.driverProfileId === s.drv.profileId)!;
    expect(row.pendingNetPaise).toBe(102_000);
    expect(row.pendingEntryCount).toBe(3);
    expect(row.oldestPendingAt).not.toBeNull();
    expect(row.cashCommissionDuePaise).toBe(9_000);
    expect(row.cashDuesRecoveredPreviewPaise).toBe(9_000);
    expect(row.payoutPreviewPaise).toBe(93_000);
    expect(row.hasPayoutAccount).toBe(true);
    expect(row.accountLast4).toBe('9012');
    expect(row.feeNetPaise).toBe(0);
    expect(row.openPayout).toBeNull();
  });

  it('creates a payout bundling all unbatched entries (net of adjustments), never cash entries', async () => {
    const s = await seedDriverWithEarnings();
    const adm = await admin();
    const { payout, replayed } = await createDriverPayout(adm.id, {
      driverProfileId: s.drv.profileId,
      idempotencyKey: 'po-test-create-0001',
    });
    expect(replayed).toBe(false);
    // Changed by cash commission recovery: 102000 online net - 9000 cash dues = 93000.
    expect(payout.amountPaise).toBe(93_000);
    expect(payout.cashDuesRecoveredPaise).toBe(9_000);
    expect(payout.status).toBe('PROCESSING');
    expect(payout.providerName).toBe('manual');
    expect(payout.payoutRef).toMatch(/^PO-\d{8}-[A-Z2-9]{5}$/);
    expect(payout.entryCount).toBe(3);

    const linked = await prisma.driverEarningLedgerEntry.findMany({
      where: { payoutId: payout.id },
      select: { id: true },
    });
    expect(linked.map((e) => e.id).sort()).toEqual([...s.entryIds].sort());
    const cashEntry = await prisma.driverEarningLedgerEntry.findUniqueOrThrow({
      where: { id: s.cash.entryId! },
    });
    expect(cashEntry.payoutId).toBeNull();
    expect(cashEntry.status).toBe('CASH_COLLECTED');
    expect(cashEntry.cashDuesRecoveredAt).not.toBeNull();
    expect(cashEntry.cashDuesPayoutId).toBe(payout.id);
    // statuses unchanged until the payout is marked paid
    expect(
      (
        await prisma.driverEarningLedgerEntry.findUniqueOrThrow({
          where: { id: s.adj.adjustmentId! },
        })
      ).status
    ).toBe('ADJUSTED');

    const audit = await prisma.adminAuditLog.findMany({
      where: { targetType: 'DRIVER_PAYOUT', targetId: payout.id },
    });
    expect(audit.map((a) => a.action)).toEqual(['SETTLEMENT_PAYOUT_CREATED']);
    expect(audit[0]!.adminUserId).toBe(adm.id);

    const row = (await listSettlementDrivers()).find((r) => r.driverProfileId === s.drv.profileId)!;
    expect(row.pendingNetPaise).toBe(0);
    expect(row.cashCommissionDuePaise).toBe(0); // recovered, no longer outstanding
    expect(row.openPayout).toMatchObject({
      id: payout.id,
      status: 'PROCESSING',
      amountPaise: 93_000,
    });

    // nothing left to bundle
    await expect(
      createDriverPayout(adm.id, {
        driverProfileId: s.drv.profileId,
        idempotencyKey: 'po-test-create-0002',
      })
    ).rejects.toThrow(/Nothing to pay/);
  });

  it('refuses to pay a driver with no positive balance', async () => {
    const adm = await admin();
    const drv = await createDriver(MOBILES[1]!, 'Empty Driver');
    await createPayoutAccount(drv.profileId);
    await expect(
      createDriverPayout(adm.id, {
        driverProfileId: drv.profileId,
        idempotencyKey: 'po-test-empty-0001',
      })
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(
      createDriverPayout(adm.id, {
        driverProfileId: 'does-not-exist',
        idempotencyKey: 'po-test-empty-0002',
      })
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('is idempotent on the client key and rejects reuse for another driver', async () => {
    const s = await seedDriverWithEarnings();
    const adm = await admin();
    const input = { driverProfileId: s.drv.profileId, idempotencyKey: 'po-test-idem-0001' };
    const first = await createDriverPayout(adm.id, input);
    const second = await createDriverPayout(adm.id, input);
    expect(second.replayed).toBe(true);
    expect(second.payout.id).toBe(first.payout.id);
    expect(await prisma.driverPayout.count({ where: { driverProfileId: s.drv.profileId } })).toBe(
      1
    );

    const other = await createDriver(MOBILES[2]!, 'Other Driver');
    await createPayoutAccount(other.profileId);
    await expect(
      createDriverPayout(adm.id, {
        driverProfileId: other.profileId,
        idempotencyKey: input.idempotencyKey,
      })
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('batches every entry exactly once when two admins race', async () => {
    const s = await seedDriverWithEarnings();
    const adm = await admin();
    const results = await Promise.allSettled([
      createDriverPayout(adm.id, {
        driverProfileId: s.drv.profileId,
        idempotencyKey: 'po-test-race-0001',
      }),
      createDriverPayout(adm.id, {
        driverProfileId: s.drv.profileId,
        idempotencyKey: 'po-test-race-0002',
      }),
      createDriverPayout(adm.id, {
        driverProfileId: s.drv.profileId,
        idempotencyKey: 'po-test-race-0003',
      }),
    ]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(ok).toHaveLength(1);
    expect(rejected).toHaveLength(2);
    for (const r of rejected) {
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(ConflictError);
    }
    const payouts = await prisma.driverPayout.findMany({
      where: { driverProfileId: s.drv.profileId },
    });
    expect(payouts).toHaveLength(1);
    expect(payouts[0]!.amountPaise).toBe(93_000);
    expect(payouts[0]!.cashDuesRecoveredPaise).toBe(9_000);
    const entries = await prisma.driverEarningLedgerEntry.findMany({
      where: { id: { in: s.entryIds } },
      select: { payoutId: true },
    });
    expect(entries.every((e) => e.payoutId === payouts[0]!.id)).toBe(true);
  });

  it('returns the same payout for concurrent double submits with one key', async () => {
    const s = await seedDriverWithEarnings();
    const adm = await admin();
    const input = { driverProfileId: s.drv.profileId, idempotencyKey: 'po-test-double-0001' };
    const [x, y] = await Promise.all([
      createDriverPayout(adm.id, input),
      createDriverPayout(adm.id, input),
    ]);
    expect(x.payout.id).toBe(y.payout.id);
    expect([x.replayed, y.replayed].sort()).toEqual([false, true]);
    expect(await prisma.driverPayout.count({ where: { driverProfileId: s.drv.profileId } })).toBe(
      1
    );
  });

  it('marks a payout paid: settles entries, notifies the driver and writes an audit entry', async () => {
    const s = await seedDriverWithEarnings();
    const adm = await admin();
    const { payout } = await createDriverPayout(adm.id, {
      driverProfileId: s.drv.profileId,
      idempotencyKey: 'po-test-paid-0001',
    });

    const paid = await markDriverPayoutPaid(adm.id, payout.id, {
      manualReference: 'UTR123456789',
      notes: 'HDFC transfer',
    });
    expect(paid.status).toBe('SETTLED');
    expect(paid.settledAt).not.toBeNull();
    expect(paid.manualReference).toBe('UTR123456789');
    expect(paid.notes).toBe('HDFC transfer');

    const entries = await prisma.driverEarningLedgerEntry.findMany({
      where: { payoutId: payout.id },
    });
    expect(entries).toHaveLength(3);
    expect(entries.every((e) => e.status === 'SETTLED')).toBe(true);

    const notification = await prisma.notification.findUnique({
      where: { idempotencyKey: `payout.settled:${payout.id}` },
    });
    expect(notification).not.toBeNull();
    expect(notification!.recipientUserId).toBe(s.drv.userId);
    expect(notification!.category).toBe('PAYMENT');
    expect(notification!.titleKey).toBe('notifications.events.payoutSettledTitle');

    const actions = (
      await prisma.adminAuditLog.findMany({
        where: { targetId: payout.id },
        orderBy: { createdAt: 'asc' },
      })
    ).map((a) => a.action);
    expect(actions).toEqual(['SETTLEMENT_PAYOUT_CREATED', 'SETTLEMENT_PAYOUT_MARKED_PAID']);

    // terminal state
    await expect(
      markDriverPayoutPaid(adm.id, payout.id, { manualReference: 'UTR999999999' })
    ).rejects.toThrow(/already settled/);
    await expect(
      markDriverPayoutFailed(adm.id, payout.id, { reason: 'too late' })
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(
      markDriverPayoutPaid(adm.id, 'missing-payout-id', { manualReference: 'UTR999999999' })
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('rejects a bank reference already used by another settled payout', async () => {
    const s1 = await seedDriverWithEarnings();
    const adm = await admin();
    const p1 = await createDriverPayout(adm.id, {
      driverProfileId: s1.drv.profileId,
      idempotencyKey: 'po-test-ref-0001',
    });
    await markDriverPayoutPaid(adm.id, p1.payout.id, { manualReference: 'UTRDUP123456' });

    const drv2 = await createDriver(MOBILES[2]!, 'Second Driver');
    await createPayoutAccount(drv2.profileId);
    await createCompletedTrip({
      customerId: s1.cust.id,
      driverProfileId: drv2.profileId,
      at: new Date(),
      method: 'online',
      amountPaise: 20_000,
    });
    const p2 = await createDriverPayout(adm.id, {
      driverProfileId: drv2.profileId,
      idempotencyKey: 'po-test-ref-0002',
    });
    await expect(
      markDriverPayoutPaid(adm.id, p2.payout.id, { manualReference: 'utrdup123456' })
    ).rejects.toThrow(/already used/);
    const still = await prisma.driverPayout.findUniqueOrThrow({ where: { id: p2.payout.id } });
    expect(still.status).toBe('PROCESSING');
  });

  it('marks a payout failed: unlinks entries (statuses kept) so they can be re-batched', async () => {
    const s = await seedDriverWithEarnings();
    const adm = await admin();
    const { payout } = await createDriverPayout(adm.id, {
      driverProfileId: s.drv.profileId,
      idempotencyKey: 'po-test-fail-0001',
    });
    const failed = await markDriverPayoutFailed(adm.id, payout.id, { reason: 'Account closed' });
    expect(failed.status).toBe('FAILED');
    expect(failed.failureReason).toBe('Account closed');

    const entries = await prisma.driverEarningLedgerEntry.findMany({
      where: { id: { in: s.entryIds } },
    });
    expect(entries.every((e) => e.payoutId === null)).toBe(true);
    expect(
      entries
        .filter((e) => e.entryType === 'EARNING')
        .every((e) => e.status === 'PENDING_SETTLEMENT')
    ).toBe(true);
    expect(entries.find((e) => e.entryType === 'REFUND_ADJUSTMENT')!.status).toBe('ADJUSTED');
    // the cash commission recovery is undone together with the unlinking
    const cashEntry = await prisma.driverEarningLedgerEntry.findUniqueOrThrow({
      where: { id: s.cash.entryId! },
    });
    expect(cashEntry.cashDuesRecoveredAt).toBeNull();
    expect(cashEntry.cashDuesPayoutId).toBeNull();
    expect(
      (await prisma.driverPayout.findUniqueOrThrow({ where: { id: payout.id } }))
        .cashDuesRecoveredPaise
    ).toBe(0);

    await expect(
      markDriverPayoutPaid(adm.id, payout.id, { manualReference: 'UTR000111222' })
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(
      markDriverPayoutFailed(adm.id, payout.id, { reason: 'again' })
    ).rejects.toBeInstanceOf(ConflictError);

    const again = await createDriverPayout(adm.id, {
      driverProfileId: s.drv.profileId,
      idempotencyKey: 'po-test-fail-0002',
    });
    expect(again.payout.amountPaise).toBe(93_000); // dues are recovered again by the new payout
    expect(again.payout.id).not.toBe(payout.id);
    expect(again.payout.entryCount).toBe(3);

    const listed = await listDriverPayouts({ take: 50 });
    expect(listed.find((p) => p.id === payout.id)!.status).toBe('FAILED');
  });

  it('denies non-admin roles settlement and analytics permissions', () => {
    const session = (role: 'CUSTOMER' | 'DRIVER' | 'ADMIN'): AuthSession => ({
      userId: 'u1',
      roles: [role],
      role,
    });
    for (const role of ['CUSTOMER', 'DRIVER'] as const) {
      expect(() => assertPermission(session(role), 'settlement:manage')).toThrow(ForbiddenError);
      expect(() => assertPermission(session(role), 'analytics:read')).toThrow(ForbiddenError);
    }
    expect(() => assertPermission(session('ADMIN'), 'settlement:manage')).not.toThrow();
    expect(() => assertPermission(session('ADMIN'), 'analytics:read')).not.toThrow();
  });

  it('builds the driver statement from own data only and tracks settled-in-period', async () => {
    const s = await seedDriverWithEarnings();
    // another driver with their own earnings and payout that must never leak
    const other = await createDriver(MOBILES[2]!, 'Other Statement Driver');
    await createPayoutAccount(other.profileId);
    await createCompletedTrip({
      customerId: s.cust.id,
      driverProfileId: other.profileId,
      at: new Date(),
      method: 'online',
      amountPaise: 777_700,
    });
    const adm = await admin();
    const otherPayout = await createDriverPayout(adm.id, {
      driverProfileId: other.profileId,
      idempotencyKey: 'po-test-iso-0001',
    });
    await markDriverPayoutPaid(adm.id, otherPayout.payout.id, { manualReference: 'UTRISO000001' });

    const range = parseStatementRange({ preset: 'this_month' });
    const before = await getDriverStatementRepo(s.drv.userId, range);
    expect(before.totals).toEqual({
      grossPaise: 200_000, // 100000 + 40000 + 60000 cash (adjustment is reported separately)
      commissionPaise: 30_000, // 15000 + 6000 + 9000
      netOnlinePaise: 119_000, // 85000 + 34000
      cashCollectedPaise: 60_000,
      cashCommissionDuePaise: 9_000,
      refundAdjustmentsPaise: -17_000,
      pendingSettlementPaise: 102_000,
      settledInPeriodPaise: 0,
      feeEarningsPaise: 0,
      cashDuesOutstandingPaise: 9_000,
      cashDuesRecoveredInPeriodPaise: 0,
    });
    expect(before.entries).toHaveLength(4);
    expect(before.entries.map((e) => e.bookingRef).every((ref) => ref.startsWith('BK-T05'))).toBe(
      true
    );
    expect(before.entries.filter((e) => e.paymentMethod === 'CASH')).toHaveLength(1);
    expect(before.payouts).toHaveLength(0);
    expect(before.entries.some((e) => e.grossAmountPaise === 777_700)).toBe(false);

    const mine = await createDriverPayout(adm.id, {
      driverProfileId: s.drv.profileId,
      idempotencyKey: 'po-test-iso-0002',
    });
    await markDriverPayoutPaid(adm.id, mine.payout.id, { manualReference: 'UTRMINE00001' });

    const after = await getDriverStatementRepo(s.drv.userId, range);
    expect(after.totals.pendingSettlementPaise).toBe(0);
    // 102000 online net - 9000 recovered cash commission
    expect(after.totals.settledInPeriodPaise).toBe(93_000);
    expect(after.totals.cashDuesOutstandingPaise).toBe(0);
    expect(after.totals.cashDuesRecoveredInPeriodPaise).toBe(9_000);
    // the period total of cash commission accrued is unchanged by recovery
    expect(after.totals.cashCommissionDuePaise).toBe(9_000);
    expect(after.payouts[0]!.cashDuesRecoveredPaise).toBe(9_000);
    expect(after.payouts).toHaveLength(1);
    expect(after.payouts[0]).toMatchObject({
      payoutRef: mine.payout.payoutRef,
      status: 'SETTLED',
      manualReference: 'UTRMINE00001',
    });

    const otherView = await getDriverStatementRepo(other.userId, range);
    expect(otherView.entries).toHaveLength(1);
    expect(otherView.totals.settledInPeriodPaise).toBe(
      777_700 - Math.floor((777_700 * 1500) / 10_000)
    );
    expect(otherView.payouts.map((p) => p.payoutRef)).toEqual([otherPayout.payout.payoutRef]);

    // a period with no activity is empty, not an error
    const empty = await getDriverStatementRepo(
      s.drv.userId,
      parseStatementRange({ preset: 'custom', from: '2020-01-01', to: '2020-01-31' })
    );
    expect(empty.entries).toEqual([]);
    expect(empty.totals.grossPaise).toBe(0);
  });
});
