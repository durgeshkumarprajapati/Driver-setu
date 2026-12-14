import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createDriverPayout,
  getReconciliationForQuery,
  markDriverPayoutFailed,
} from '@/modules/administration/application/settlement-service';
import { prisma } from '@/shared/database/prisma';
import {
  cleanupByMobiles,
  createCancellationFee,
  createCompletedTrip,
  createDriver,
  createPayoutAccount,
  createUser,
  ensureTestSecret,
  uniqueRef,
} from './settlement-fixtures';

// Mobile range for this feature: +919902050001 .. +919902050030
const MOBILES = ['+919902050021', '+919902050022', '+919902050023'];
const QUERY = { preset: '7d' as const };

describe('reconciliation: cancellation fees and cash-dues recovery checks (PostgreSQL)', () => {
  beforeEach(async () => {
    ensureTestSecret();
    await cleanupByMobiles(MOBILES);
  });
  afterAll(async () => {
    await cleanupByMobiles(MOBILES);
  });

  async function actors() {
    const cust = await createUser(MOBILES[0]!, 'CUSTOMER', 'RC Customer');
    const drv = await createDriver(MOBILES[1]!, 'RC Driver');
    const adm = await createUser(MOBILES[2]!, 'ADMIN', 'RC Admin');
    return { cust, drv, adm };
  }

  const refOf = (d: { refs: object }, key: string) =>
    (d.refs as Record<string, string | undefined>)[key];

  it('flags a fee row without a retained prepayment fee, but not a matching or reversed one', async () => {
    const { cust, drv } = await actors();
    const bad = await createCancellationFee({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      feePaise: 10_000,
      retained: false,
    });
    const good = await createCancellationFee({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      feePaise: 10_000,
    });
    const reversed = await createCancellationFee({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      feePaise: 10_000,
      retained: false,
      status: 'REVERSED',
    });
    // a fee whose booking has no prepayment at all
    const orphanBooking = await createCancellationFee({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      feePaise: 5_000,
    });
    await prisma.bookingPrepayment.delete({ where: { bookingId: orphanBooking.bookingId } });

    const report = await getReconciliationForQuery(QUERY);
    const flagged = report.discrepancies
      .filter((d) => d.type === 'FEE_WITHOUT_RETAINED_FEE')
      .map((d) => refOf(d, 'entryId'));
    expect(flagged).toContain(bad.feeId);
    expect(flagged).toContain(orphanBooking.feeId);
    expect(flagged).not.toContain(good.feeId);
    expect(flagged).not.toContain(reversed.feeId);
    const badItem = report.discrepancies.find((d) => refOf(d, 'entryId') === bad.feeId)!;
    expect(badItem).toMatchObject({ expectedPaise: 10_000, actualPaise: 0 });
    expect(report.status).toBe('issues');
  });

  it('a payout created through the real flow (dues + fees + refunds) reconciles cleanly', async () => {
    const { cust, drv, adm } = await actors();
    await createPayoutAccount(drv.profileId);
    await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      at: new Date(),
      method: 'online',
      amountPaise: 100_000,
    });
    await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      at: new Date(),
      method: 'cash',
      amountPaise: 60_000,
    });
    await createCancellationFee({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      feePaise: 10_000,
    });
    const { payout } = await createDriverPayout(adm.id, {
      driverProfileId: drv.profileId,
      idempotencyKey: 'rc-test-clean-0001',
    });
    expect(payout.amountPaise).toBe(85_000 + 8_500 - 9_000);

    const report = await getReconciliationForQuery(QUERY);
    const mine = report.discrepancies.filter((d) => refOf(d, 'payoutId') === payout.id);
    expect(mine).toEqual([]);

    // after a failure the recovery is undone and still nothing is reported for it
    await markDriverPayoutFailed(adm.id, payout.id, { reason: 'bank rejected' });
    const after = await getReconciliationForQuery(QUERY);
    expect(after.discrepancies.filter((d) => refOf(d, 'payoutId') === payout.id)).toEqual([]);
  });

  it('flags a payout whose amount differs from online + fees - recovered dues', async () => {
    const { cust, drv } = await actors();
    const t = await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      at: new Date(),
      method: 'online',
      amountPaise: 100_000, // net 85000
    });
    const fee = await createCancellationFee({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      feePaise: 10_000, // net 8500
    });
    const mk = async (amountPaise: number, recovered: number) => {
      const po = await prisma.driverPayout.create({
        data: {
          payoutRef: uniqueRef('PO-RC'),
          driverProfileId: drv.profileId,
          amountPaise,
          cashDuesRecoveredPaise: recovered,
          status: 'PROCESSING',
          idempotencyKey: uniqueRef('idem-rc'),
          providerName: 'manual',
        },
      });
      return po;
    };
    const wrong = await mk(93_500, 1_000); // should be 85000 + 8500 - 1000 = 92500
    await prisma.driverEarningLedgerEntry.update({
      where: { id: t.entryId! },
      data: { payoutId: wrong.id },
    });
    await prisma.bookingCancellationFee.update({
      where: { id: fee.feeId },
      data: { payoutId: wrong.id },
    });
    // 1000 recovered must be backed by entries, otherwise it is also reported as a recovery mismatch
    const report = await getReconciliationForQuery(QUERY);
    const item = report.discrepancies.find(
      (d) => d.type === 'PAYOUT_AMOUNT_MISMATCH' && refOf(d, 'payoutId') === wrong.id
    );
    expect(item).toMatchObject({ expectedPaise: 93_500, actualPaise: 92_500 });
  });

  it('flags recovered dues on a failed payout', async () => {
    const { drv } = await actors();
    const failed = await prisma.driverPayout.create({
      data: {
        payoutRef: uniqueRef('PO-RC'),
        driverProfileId: drv.profileId,
        amountPaise: 5_000,
        cashDuesRecoveredPaise: 2_000,
        status: 'FAILED',
        idempotencyKey: uniqueRef('idem-rc'),
        providerName: 'manual',
        failureReason: 'test',
      },
    });
    const report = await getReconciliationForQuery(QUERY);
    const item = report.discrepancies.find(
      (d) => d.type === 'RECOVERED_DUES_ON_FAILED_PAYOUT' && refOf(d, 'payoutId') === failed.id
    );
    expect(item).toMatchObject({ expectedPaise: 0, actualPaise: 2_000 });
  });

  it('flags cash dues recovered twice: a payout claiming more than its entries, and stray recovery flags', async () => {
    const { cust, drv } = await actors();
    const cash = await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      at: new Date(),
      method: 'cash',
      amountPaise: 60_000, // commission 9000
    });
    // two settled payouts both claim the same 9000 of dues, but the entry points to only one
    const mk = (recovered: number) =>
      prisma.driverPayout.create({
        data: {
          payoutRef: uniqueRef('PO-RC'),
          driverProfileId: drv.profileId,
          amountPaise: 1_000,
          cashDuesRecoveredPaise: recovered,
          status: 'SETTLED',
          idempotencyKey: uniqueRef('idem-rc'),
          providerName: 'manual',
          settledAt: new Date(),
        },
      });
    const first = await mk(9_000);
    const second = await mk(9_000);
    await prisma.driverEarningLedgerEntry.update({
      where: { id: cash.entryId! },
      data: { cashDuesRecoveredAt: new Date(), cashDuesPayoutId: first.id },
    });
    // a second cash entry flagged recovered without any payout
    const stray = await createCompletedTrip({
      customerId: cust.id,
      driverProfileId: drv.profileId,
      at: new Date(),
      method: 'cash',
      amountPaise: 20_000,
    });
    await prisma.driverEarningLedgerEntry.update({
      where: { id: stray.entryId! },
      data: { cashDuesRecoveredAt: new Date() },
    });

    const report = await getReconciliationForQuery(QUERY);
    const twice = report.discrepancies.filter((d) => d.type === 'CASH_DUES_RECOVERED_TWICE');
    expect(twice.find((d) => refOf(d, 'payoutId') === second.id)).toMatchObject({
      expectedPaise: 9_000,
      actualPaise: 0,
    });
    expect(twice.find((d) => refOf(d, 'payoutId') === first.id)).toBeUndefined(); // 9000 == 9000
    expect(twice.find((d) => refOf(d, 'entryId') === stray.entryId)).toBeDefined();
  });
});
