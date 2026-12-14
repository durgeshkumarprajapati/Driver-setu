import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createDriverPayout,
  exportSettlementCsv,
  listDriverPayouts,
  listSettlementDrivers,
  markDriverPayoutFailed,
  markDriverPayoutPaid,
} from '@/modules/administration/application/settlement-service';
import {
  previewBulkPayouts,
  runBulkPayouts,
} from '@/modules/payout-workflow/application/bulk-payout-service';
import { listDriverPayoutHistory } from '@/modules/driver';
import { parseStatementRange } from '@/modules/driver/domain/statement';
import { getDriverStatementRepo } from '@/modules/driver/infrastructure/driver-statement-repository';
import { prisma } from '@/shared/database/prisma';
import { ConflictError } from '@/shared/errors';
import {
  cleanupByMobiles,
  createCancellationFee,
  createCompletedTrip,
  createDriver,
  createPayoutAccount,
  createRefundWithAdjustment,
  createUser,
  ensureTestSecret,
} from './settlement-fixtures';

// Mobile range for this feature: +919902050001 .. +919902050030
const MOBILES = [
  '+919902050001', // customer
  '+919902050002', // driver 1
  '+919902050003', // driver 2
  '+919902050004', // admin
  '+919902050005', // driver 3
];

const DAY = 24 * 3_600_000;

describe('payout workflow: cash commission recovery + cancellation fees (PostgreSQL)', () => {
  beforeEach(async () => {
    ensureTestSecret();
    await cleanupByMobiles(MOBILES);
  });
  afterAll(async () => {
    await cleanupByMobiles(MOBILES);
  });

  async function actors() {
    const cust = await createUser(MOBILES[0]!, 'CUSTOMER', 'PW Customer');
    const adm = await createUser(MOBILES[3]!, 'ADMIN', 'PW Admin');
    const drv = await createDriver(MOBILES[1]!, 'PW Driver');
    await createPayoutAccount(drv.profileId);
    return { cust, adm, drv };
  }

  /**
   * Online trip 100000 (net 85000) with a 20000 refund (adjustment net -17000), cash trips
   * 60000 (commission 9000, 2 days old) and 40000 (commission 6000, 1 day old), and a 10000
   * cancellation fee (commission 1500, driver net 8500).
   *   online net = 85000 - 17000 = 68000 ; fees = 8500 ; available = 76500
   *   dues = 9000 + 6000 = 15000 (both fit) -> payout = 76500 - 15000 = 61500
   */
  async function seedFull() {
    const { cust, adm, drv } = await actors();
    const now = Date.now();
    const online = await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      at: new Date(now - 3 * DAY),
      method: 'online',
      amountPaise: 100_000,
      paymentStatus: 'PARTIALLY_REFUNDED',
      refundedPaise: 20_000,
    });
    const adj = await createRefundWithAdjustment({
      paymentId: online.paymentId,
      tripId: online.tripId,
      parentEntryId: online.entryId!,
      driverProfileId: drv.profileId,
      amountPaise: 20_000,
      at: new Date(now - 3 * DAY),
    });
    const cashOld = await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      at: new Date(now - 2 * DAY),
      method: 'cash',
      amountPaise: 60_000,
    });
    const cashNew = await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      at: new Date(now - 1 * DAY),
      method: 'cash',
      amountPaise: 40_000,
    });
    const fee = await createCancellationFee({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      feePaise: 10_000,
      at: new Date(), // today: inside "this month" even on the 1st
    });
    return { cust, adm, drv, online, adj, cashOld, cashNew, fee };
  }

  it('creates a payout with exact amounts: online + fees - recovered cash dues', async () => {
    const s = await seedFull();
    const rows = await listSettlementDrivers();
    const row = rows.find((r) => r.driverProfileId === s.drv.profileId)!;
    expect(row).toMatchObject({
      pendingNetPaise: 68_000,
      feeNetPaise: 8_500,
      feeEntryCount: 1,
      cashCommissionDuePaise: 15_000,
      cashDuesRecoveredPreviewPaise: 15_000,
      payoutPreviewPaise: 61_500,
      hasPayoutAccount: true,
    });

    const { payout, replayed } = await createDriverPayout(s.adm.id, {
      driverProfileId: s.drv.profileId,
      idempotencyKey: 'pw-test-full-0001',
    });
    expect(replayed).toBe(false);
    expect(payout.amountPaise).toBe(61_500);
    expect(payout.cashDuesRecoveredPaise).toBe(15_000);
    expect(payout.feeEntryCount).toBe(1);
    expect(payout.feeNetPaise).toBe(8_500);
    expect(payout.entryCount).toBe(2); // earning + refund adjustment

    const row2 = await prisma.driverPayout.findUniqueOrThrow({ where: { id: payout.id } });
    expect(row2.amountPaise).toBe(61_500);
    expect(row2.cashDuesRecoveredPaise).toBe(15_000);

    const cash = await prisma.driverEarningLedgerEntry.findMany({
      where: { id: { in: [s.cashOld.entryId!, s.cashNew.entryId!] } },
    });
    for (const e of cash) {
      expect(e.cashDuesRecoveredAt).not.toBeNull();
      expect(e.cashDuesPayoutId).toBe(payout.id);
      expect(e.payoutId).toBeNull(); // cash entries are never batched as earnings
      expect(e.status).toBe('CASH_COLLECTED');
    }
    const fee = await prisma.bookingCancellationFee.findUniqueOrThrow({
      where: { id: s.fee.feeId },
    });
    expect(fee.payoutId).toBe(payout.id);
    expect(fee.status).toBe('PENDING_SETTLEMENT'); // settled only when paid

    const audit = await prisma.adminAuditLog.findFirstOrThrow({
      where: { targetType: 'DRIVER_PAYOUT', targetId: payout.id },
    });
    expect(audit.metadataJson).toMatchObject({
      amountPaise: 61_500,
      onlineNetPaise: 68_000,
      feeNetPaise: 8_500,
      cashDuesRecoveredPaise: 15_000,
      recoveredDueCount: 2,
    });

    // the driver is told a payout is being processed
    const note = await prisma.notification.findUnique({
      where: { idempotencyKey: `payout.created:${payout.id}` },
    });
    expect(note).not.toBeNull();
    expect(note!.recipientUserId).toBe(s.drv.userId);
    expect(note!.titleKey).toBe('notifications.events.payoutCreatedTitle');

    // nothing left: online, fees and dues are all consumed
    await expect(
      createDriverPayout(s.adm.id, {
        driverProfileId: s.drv.profileId,
        idempotencyKey: 'pw-test-full-0002',
      })
    ).rejects.toThrow(/Nothing to pay/);
  });

  it('recovers whole entries oldest first and carries the rest over', async () => {
    const { cust, adm, drv } = await actors();
    const now = Date.now();
    // online net 85000; dues: 50000 (oldest), 50000 (newer) -> only the oldest fits
    await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      at: new Date(now - 3 * DAY),
      method: 'online',
      amountPaise: 100_000,
    });
    const old = await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      at: new Date(now - 2 * DAY),
      method: 'cash',
      amountPaise: 100_000,
      commissionBps: 5000,
    });
    const young = await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      at: new Date(now - 1 * DAY),
      method: 'cash',
      amountPaise: 100_000,
      commissionBps: 5000,
    });

    const first = await createDriverPayout(adm.id, {
      driverProfileId: drv.profileId,
      idempotencyKey: 'pw-test-carry-0001',
    });
    expect(first.payout.amountPaise).toBe(35_000); // 85000 - 50000
    expect(first.payout.cashDuesRecoveredPaise).toBe(50_000);
    const oldRow = await prisma.driverEarningLedgerEntry.findUniqueOrThrow({
      where: { id: old.entryId! },
    });
    const youngRow = await prisma.driverEarningLedgerEntry.findUniqueOrThrow({
      where: { id: young.entryId! },
    });
    expect(oldRow.cashDuesPayoutId).toBe(first.payout.id);
    expect(youngRow.cashDuesRecoveredAt).toBeNull(); // carried over
    expect(
      (await listSettlementDrivers()).find((r) => r.driverProfileId === drv.profileId)!
        .cashCommissionDuePaise
    ).toBe(50_000);

    // new online earnings arrive: the carried-over due is recovered by the next payout
    await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      at: new Date(),
      method: 'online',
      amountPaise: 100_000,
    });
    const second = await createDriverPayout(adm.id, {
      driverProfileId: drv.profileId,
      idempotencyKey: 'pw-test-carry-0002',
    });
    expect(second.payout.amountPaise).toBe(35_000); // 85000 - 50000
    expect(second.payout.cashDuesRecoveredPaise).toBe(50_000);
    expect(
      (await prisma.driverEarningLedgerEntry.findUniqueOrThrow({ where: { id: young.entryId! } }))
        .cashDuesPayoutId
    ).toBe(second.payout.id);
  });

  it('dues larger than the balance carry over (payout is the plain balance)', async () => {
    const { cust, adm, drv } = await actors();
    await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      at: new Date(),
      method: 'online',
      amountPaise: 10_000, // net 8500
    });
    const cash = await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      at: new Date(),
      method: 'cash',
      amountPaise: 200_000, // commission 30000
    });
    const { payout } = await createDriverPayout(adm.id, {
      driverProfileId: drv.profileId,
      idempotencyKey: 'pw-test-big-dues-1',
    });
    expect(payout.amountPaise).toBe(8_500);
    expect(payout.cashDuesRecoveredPaise).toBe(0);
    const e = await prisma.driverEarningLedgerEntry.findUniqueOrThrow({
      where: { id: cash.entryId! },
    });
    expect(e.cashDuesRecoveredAt).toBeNull();
  });

  it('answers 409 "Nothing to pay" and keeps dues outstanding when dues absorb the balance or the balance is negative', async () => {
    const { cust, adm, drv } = await actors();
    // online net 50000, cash commission 50000: amount would be exactly 0
    await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      at: new Date(),
      method: 'online',
      amountPaise: 100_000,
      commissionBps: 5000,
    });
    const cash = await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      at: new Date(),
      method: 'cash',
      amountPaise: 100_000,
      commissionBps: 5000,
    });
    await expect(
      createDriverPayout(adm.id, {
        driverProfileId: drv.profileId,
        idempotencyKey: 'pw-test-zero-0001',
      })
    ).rejects.toThrow(/Nothing to pay/);
    expect(await prisma.driverPayout.count({ where: { driverProfileId: drv.profileId } })).toBe(0);
    const e = await prisma.driverEarningLedgerEntry.findUniqueOrThrow({
      where: { id: cash.entryId! },
    });
    expect(e.cashDuesRecoveredAt).toBeNull();
    expect(e.cashDuesPayoutId).toBeNull();
    const online = await prisma.driverEarningLedgerEntry.findMany({
      where: { driverProfileId: drv.profileId, status: 'PENDING_SETTLEMENT' },
    });
    expect(online.every((x) => x.payoutId === null)).toBe(true);
  });

  it('answers 409 for a negative balance (refund adjustments exceed earnings) and recovers nothing', async () => {
    const { cust, adm, drv } = await actors();
    const t = await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      at: new Date(),
      method: 'online',
      amountPaise: 10_000, // net 8500
    });
    // an (inconsistent but possible) over-sized adjustment: net -17000 -> balance -8500
    await createRefundWithAdjustment({
      paymentId: t.paymentId,
      tripId: t.tripId,
      parentEntryId: t.entryId!,
      driverProfileId: drv.profileId,
      amountPaise: 20_000,
      at: new Date(),
    });
    const cash = await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      at: new Date(),
      method: 'cash',
      amountPaise: 1_000, // commission 150
    });
    await expect(
      createDriverPayout(adm.id, {
        driverProfileId: drv.profileId,
        idempotencyKey: 'pw-test-neg-0001',
      })
    ).rejects.toBeInstanceOf(ConflictError);
    const e = await prisma.driverEarningLedgerEntry.findUniqueOrThrow({
      where: { id: cash.entryId! },
    });
    expect(e.cashDuesRecoveredAt).toBeNull();
    expect(await prisma.driverPayout.count({ where: { driverProfileId: drv.profileId } })).toBe(0);
    const row = (await listSettlementDrivers()).find((r) => r.driverProfileId === drv.profileId)!;
    expect(row.payoutPreviewPaise).toBe(0);
    expect(row.cashCommissionDuePaise).toBe(150);
  });

  it('excludes REVERSED and already-linked fees from a payout', async () => {
    const { cust, adm, drv } = await actors();
    const live = await createCancellationFee({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      feePaise: 10_000,
    });
    const reversed = await createCancellationFee({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      feePaise: 20_000,
      status: 'REVERSED',
    });
    const { payout } = await createDriverPayout(adm.id, {
      driverProfileId: drv.profileId,
      idempotencyKey: 'pw-test-fee-only-1',
    });
    expect(payout.amountPaise).toBe(8_500); // fees only, no ledger entries
    expect(payout.entryCount).toBe(0);
    expect(payout.feeEntryCount).toBe(1);
    expect(
      (await prisma.bookingCancellationFee.findUniqueOrThrow({ where: { id: live.feeId } }))
        .payoutId
    ).toBe(payout.id);
    const rev = await prisma.bookingCancellationFee.findUniqueOrThrow({
      where: { id: reversed.feeId },
    });
    expect(rev.payoutId).toBeNull();
    expect(rev.status).toBe('REVERSED');
  });

  it('mark failed undoes the recovery and the fee linkage; they can be paid by the next payout', async () => {
    const s = await seedFull();
    const { payout } = await createDriverPayout(s.adm.id, {
      driverProfileId: s.drv.profileId,
      idempotencyKey: 'pw-test-undo-0001',
    });
    const failed = await markDriverPayoutFailed(s.adm.id, payout.id, { reason: 'Account closed' });
    expect(failed.status).toBe('FAILED');
    expect(failed.cashDuesRecoveredPaise).toBe(0);
    expect(failed.feeEntryCount).toBe(0);

    const cash = await prisma.driverEarningLedgerEntry.findMany({
      where: { id: { in: [s.cashOld.entryId!, s.cashNew.entryId!] } },
    });
    for (const e of cash) {
      expect(e.cashDuesRecoveredAt).toBeNull();
      expect(e.cashDuesPayoutId).toBeNull();
    }
    const fee = await prisma.bookingCancellationFee.findUniqueOrThrow({
      where: { id: s.fee.feeId },
    });
    expect(fee.payoutId).toBeNull();
    expect(fee.status).toBe('PENDING_SETTLEMENT');
    const audit = await prisma.adminAuditLog.findFirstOrThrow({
      where: { targetId: payout.id, action: 'SETTLEMENT_PAYOUT_MARKED_FAILED' },
    });
    expect(audit.metadataJson).toMatchObject({
      releasedFeeCount: 1,
      cashDuesUndoneCount: 2,
      cashDuesUndonePaise: 15_000,
    });

    const again = await createDriverPayout(s.adm.id, {
      driverProfileId: s.drv.profileId,
      idempotencyKey: 'pw-test-undo-0002',
    });
    expect(again.payout.amountPaise).toBe(61_500);
    expect(again.payout.cashDuesRecoveredPaise).toBe(15_000);
    expect(again.payout.feeEntryCount).toBe(1);
  });

  it('mark paid settles entries and fees and keeps the dues recovered', async () => {
    const s = await seedFull();
    const { payout } = await createDriverPayout(s.adm.id, {
      driverProfileId: s.drv.profileId,
      idempotencyKey: 'pw-test-paid-0001',
    });
    const paid = await markDriverPayoutPaid(s.adm.id, payout.id, {
      manualReference: 'UTRPW0000001',
    });
    expect(paid.status).toBe('SETTLED');
    expect(paid.amountPaise).toBe(61_500);
    expect(paid.cashDuesRecoveredPaise).toBe(15_000);

    const ledger = await prisma.driverEarningLedgerEntry.findMany({
      where: { payoutId: payout.id },
    });
    expect(ledger).toHaveLength(2);
    expect(ledger.every((e) => e.status === 'SETTLED')).toBe(true);
    const fee = await prisma.bookingCancellationFee.findUniqueOrThrow({
      where: { id: s.fee.feeId },
    });
    expect(fee.status).toBe('SETTLED');
    expect(fee.payoutId).toBe(payout.id);
    const cash = await prisma.driverEarningLedgerEntry.findMany({
      where: { cashDuesPayoutId: payout.id },
    });
    expect(cash).toHaveLength(2);
    expect(cash.every((e) => e.cashDuesRecoveredAt !== null && e.status === 'CASH_COLLECTED')).toBe(
      true
    );

    // driver-facing numbers
    const history = await listDriverPayoutHistory(s.drv.userId);
    expect(history.pendingSettlementPaise).toBe(0);
    expect(history.feeEarningsPendingPaise).toBe(0);
    expect(history.cashCommissionDuePaise).toBe(0);
    expect(history.cashDuesRecoveredPaise).toBe(15_000);
    expect(history.totalSettledPaise).toBe(61_500);
    expect(history.payouts[0]).toMatchObject({
      manualReference: 'UTRPW0000001',
      cashDuesRecoveredPaise: 15_000,
      feeNetPaise: 8_500,
      feeCount: 1,
    });
    expect(history.payoutAccount).toMatchObject({ accountLast4: '9012', ifsc: 'HDFC0001234' });
    expect(JSON.stringify(history)).not.toContain('123456789012');

    const statement = await getDriverStatementRepo(
      s.drv.userId,
      parseStatementRange({ preset: 'this_month' })
    );
    expect(statement.fees).toHaveLength(1);
    expect(statement.fees[0]).toMatchObject({ feePaise: 10_000, driverNetPaise: 8_500 });
    expect(statement.totals.cashDuesOutstandingPaise).toBe(0);
  });

  it('shows pending fees and outstanding dues to the driver before payout', async () => {
    const s = await seedFull();
    const history = await listDriverPayoutHistory(s.drv.userId);
    // online earnings 85000 - refund adjustment 17000 + fees 8500 (same definition as the admin list)
    expect(history.pendingSettlementPaise).toBe(76_500);
    expect(history.feeEarningsPendingPaise).toBe(8_500);
    expect(history.cashCommissionDuePaise).toBe(15_000);
    expect(history.cashDuesRecoveredPaise).toBe(0);
  });

  it('is idempotent on the key: a replay recovers dues and links fees exactly once', async () => {
    const s = await seedFull();
    const input = { driverProfileId: s.drv.profileId, idempotencyKey: 'pw-test-idem-0001' };
    const first = await createDriverPayout(s.adm.id, input);
    const second = await createDriverPayout(s.adm.id, input);
    expect(second.replayed).toBe(true);
    expect(second.payout.id).toBe(first.payout.id);
    expect(second.payout.amountPaise).toBe(61_500);
    expect(await prisma.driverPayout.count({ where: { driverProfileId: s.drv.profileId } })).toBe(
      1
    );
    expect(
      await prisma.driverEarningLedgerEntry.count({
        where: { cashDuesPayoutId: first.payout.id },
      })
    ).toBe(2);
  });

  it('three concurrent creates produce one payout and recover dues once', async () => {
    const s = await seedFull();
    const results = await Promise.allSettled(
      ['a', 'b', 'c'].map((k) =>
        createDriverPayout(s.adm.id, {
          driverProfileId: s.drv.profileId,
          idempotencyKey: `pw-test-race-000${k}`,
        })
      )
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const r of results.filter((x) => x.status === 'rejected')) {
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(ConflictError);
    }
    const payouts = await prisma.driverPayout.findMany({
      where: { driverProfileId: s.drv.profileId },
    });
    expect(payouts).toHaveLength(1);
    expect(payouts[0]!.amountPaise).toBe(61_500);
    expect(payouts[0]!.cashDuesRecoveredPaise).toBe(15_000);
    const recovered = await prisma.driverEarningLedgerEntry.aggregate({
      where: { driverProfileId: s.drv.profileId, cashDuesRecoveredAt: { not: null } },
      _sum: { commissionPaise: true },
    });
    expect(recovered._sum.commissionPaise).toBe(15_000);
  });

  it('blocks a payout for a driver without a payout account and changes nothing', async () => {
    const { cust, adm } = await actors();
    const noAccount = await createDriver(MOBILES[2]!, 'PW No Account');
    await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: noAccount.profileId,
      at: new Date(),
      method: 'online',
      amountPaise: 50_000,
    });
    const row = (await listSettlementDrivers()).find(
      (r) => r.driverProfileId === noAccount.profileId
    )!;
    expect(row.hasPayoutAccount).toBe(false);
    expect(row.accountLast4).toBeNull();

    let err: unknown;
    try {
      await createDriverPayout(adm.id, {
        driverProfileId: noAccount.profileId,
        idempotencyKey: 'pw-test-noacct-001',
      });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ConflictError);
    expect((err as ConflictError).message).toMatch(/payout account/i);
    expect((err as ConflictError).statusCode).toBe(409);
    expect(
      await prisma.driverPayout.count({ where: { driverProfileId: noAccount.profileId } })
    ).toBe(0);
    expect(
      await prisma.driverEarningLedgerEntry.count({
        where: { driverProfileId: noAccount.profileId, payoutId: { not: null } },
      })
    ).toBe(0);
  });

  it('bulk run: preview, create for eligible drivers only, and re-run the same day cannot pay twice', async () => {
    const { cust, adm, drv } = await actors();
    const drv2 = await createDriver(MOBILES[2]!, 'PW Driver Two');
    await createPayoutAccount(drv2.profileId);
    const noAccount = await createDriver(MOBILES[4]!, 'PW Driver No Account');
    for (const d of [drv, drv2, noAccount]) {
      await createCompletedTrip({
        customerId: cust.id,
        driverProfileId: d.profileId,
        at: new Date(),
        method: 'online',
        amountPaise: 100_000,
      });
    }
    await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      at: new Date(),
      method: 'cash',
      amountPaise: 60_000, // commission 9000
    });

    const now = new Date();
    const preview = await previewBulkPayouts(now);
    expect(preview.runDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const mine = preview.rows.filter((r) =>
      [drv.profileId, drv2.profileId, noAccount.profileId].includes(r.driverProfileId)
    );
    expect(mine).toHaveLength(3);
    const byId = new Map(mine.map((r) => [r.driverProfileId, r]));
    expect(byId.get(drv.profileId)).toMatchObject({
      eligible: true,
      pendingNetPaise: 85_000,
      cashDuesRecoveredPreviewPaise: 9_000,
      payoutPreviewPaise: 76_000,
    });
    expect(byId.get(drv2.profileId)).toMatchObject({ eligible: true, payoutPreviewPaise: 85_000 });
    expect(byId.get(noAccount.profileId)).toMatchObject({
      eligible: false,
      hasPayoutAccount: false,
    });
    // preview wrote nothing
    expect(await prisma.driverPayout.count({ where: { driverProfileId: drv.profileId } })).toBe(0);

    const ids = [drv.profileId, drv2.profileId, noAccount.profileId];
    const run1 = await runBulkPayouts(adm.id, ids, now);
    expect(run1.createdCount).toBe(2);
    expect(run1.totalPaise).toBe(76_000 + 85_000);
    const statusOf = (r: typeof run1, id: string) => r.items.find((i) => i.driverProfileId === id)!;
    expect(statusOf(run1, drv.profileId)).toMatchObject({ status: 'created', amountPaise: 76_000 });
    expect(statusOf(run1, noAccount.profileId).status).toBe('skipped');

    const run2 = await runBulkPayouts(adm.id, ids, now);
    expect(run2.createdCount).toBe(0);
    expect(statusOf(run2, drv.profileId).status).toBe('already_created');
    expect(statusOf(run2, drv2.profileId).status).toBe('already_created');
    expect(await prisma.driverPayout.count({ where: { driverProfileId: drv.profileId } })).toBe(1);
    expect(await prisma.driverPayout.count({ where: { driverProfileId: drv2.profileId } })).toBe(1);
    const p = await prisma.driverPayout.findFirstOrThrow({
      where: { driverProfileId: drv.profileId },
    });
    expect(p.idempotencyKey).toBe(`bulk-${preview.runDate}-${drv.profileId}`);
    expect(p.amountPaise).toBe(76_000);

    const audits = await prisma.adminAuditLog.findMany({
      where: { adminUserId: adm.id, action: 'SETTLEMENT_BULK_RUN' },
    });
    expect(audits).toHaveLength(2);
  });

  it('lists payouts by status', async () => {
    const s = await seedFull();
    const { payout } = await createDriverPayout(s.adm.id, {
      driverProfileId: s.drv.profileId,
      idempotencyKey: 'pw-test-filter-001',
    });
    const processing = await listDriverPayouts({ status: 'PROCESSING', take: 500 });
    expect(processing.some((p) => p.id === payout.id)).toBe(true);
    const failedList = await listDriverPayouts({ status: 'FAILED', take: 500 });
    expect(failedList.some((p) => p.id === payout.id)).toBe(false);
    await markDriverPayoutFailed(s.adm.id, payout.id, { reason: 'test failure' });
    const failedAfter = await listDriverPayouts({ status: 'FAILED', take: 500 });
    expect(failedAfter.some((p) => p.id === payout.id)).toBe(true);
  });

  it('settlement run CSV carries final amounts and the last 4 digits only (no bank details)', async () => {
    const s = await seedFull();
    const { filename, csv } = await exportSettlementCsv({ type: 'settlement_run' });
    expect(filename).toMatch(/^settlement-run-\d{4}-\d{2}-\d{2}\.csv$/);
    const header = csv.split('\r\n')[0]!;
    expect(header).toContain('final_payout_paise');
    expect(header).toContain('account_last4');
    const line = csv.split('\r\n').find((l) => l.startsWith(s.drv.profileId))!;
    expect(line).toContain(',68000,8500,15000,15000,61500,true,9012,');
    expect(csv).not.toContain('123456789012');
    expect(csv).not.toContain('HDFC0001234');
    expect(csv).not.toContain('holder@okhdfc');
  });
});
