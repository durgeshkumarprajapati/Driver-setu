import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  exportSettlementCsv,
  getReconciliationForQuery,
} from '@/modules/administration/application/settlement-service';
import { prisma } from '@/shared/database/prisma';
import {
  cleanupByMobiles,
  createBooking,
  createCompletedTrip,
  createDriver,
  createRefundWithAdjustment,
  createUser,
  uniqueRef,
} from './settlement-fixtures';

const MOBILES = ['+919901050021', '+919901050022'];
// Historic day: isolates the period-bound checks from any other data in the database.
const AT = new Date('2020-03-15T10:00:00Z');
const QUERY = { preset: 'custom' as const, from: '2020-03-15', to: '2020-03-15' };

describe('settlement reconciliation report (PostgreSQL)', () => {
  beforeEach(async () => {
    await cleanupByMobiles(MOBILES);
  });
  afterAll(async () => {
    await cleanupByMobiles(MOBILES);
  });

  async function actors() {
    const cust = await createUser(MOBILES[0]!, 'CUSTOMER', 'Recon Customer');
    const drv = await createDriver(MOBILES[1]!, 'Recon Driver');
    return { cust, drv, base: { customerId: cust.id, driverProfileId: drv.profileId, at: AT } };
  }

  // Stale PROCESSING payouts elsewhere in a shared database are not caused by these fixtures.
  const ignoringForeignStuck = <T extends { type: string }>(items: T[]) =>
    items.filter((i) => i.type !== 'PAYOUT_STUCK');

  it('reports balanced for clean data (payment + ledger + refund adjustment agree)', async () => {
    const { base, drv } = await actors();
    const t = await createCompletedTrip({
      ...base,
      method: 'online',
      amountPaise: 100_000,
      paymentStatus: 'PARTIALLY_REFUNDED',
      refundedPaise: 25_000,
    });
    await createRefundWithAdjustment({
      paymentId: t.paymentId,
      tripId: t.tripId,
      parentEntryId: t.entryId!,
      driverProfileId: drv.profileId,
      amountPaise: 25_000,
      at: AT,
    });
    await createCompletedTrip({ ...base, method: 'cash', amountPaise: 30_000 });

    const report = await getReconciliationForQuery(QUERY);
    expect(ignoringForeignStuck(report.discrepancies)).toEqual([]);
    if (report.discrepancies.length === 0) {
      expect(report.status).toBe('balanced');
      expect(report.issueCount).toBe(0);
    }
    expect(report.totals).toMatchObject({
      capturedPaymentsPaise: 130_000,
      capturedPaymentsCount: 2,
      ledgerGrossPaise: 130_000,
      ledgerEarningCount: 2,
      refundedPaise: 25_000,
      adjustmentsGrossPaise: -25_000,
    });
    expect(report.operationsSummary.capturedPaymentCount).toBeGreaterThanOrEqual(2);
  });

  it('detects seeded discrepancies with ids the admin can investigate', async () => {
    const { base, cust, drv } = await actors();

    // 1. captured payment, no ledger entry
    const noLedger = await createCompletedTrip({
      ...base,
      method: 'online',
      amountPaise: 50_000,
      ledger: false,
    });

    // 2. refund processed, no adjustment entry
    const noAdj = await createCompletedTrip({
      ...base,
      method: 'online',
      amountPaise: 80_000,
      paymentStatus: 'PARTIALLY_REFUNDED',
      refundedPaise: 10_000,
    });
    const missingAdj = await createRefundWithAdjustment({
      paymentId: noAdj.paymentId,
      tripId: noAdj.tripId,
      parentEntryId: noAdj.entryId!,
      driverProfileId: drv.profileId,
      amountPaise: 10_000,
      at: AT,
      adjustment: false,
    });

    // 3. ledger gross differs from the payment (and no longer equals commission + net)
    const mismatch = await createCompletedTrip({ ...base, method: 'online', amountPaise: 100_000 });
    await prisma.driverEarningLedgerEntry.update({
      where: { id: mismatch.entryId! },
      data: { grossAmountPaise: 90_000 },
    });

    // 4. earnings entry whose payment is not captured
    const failedPay = await createCompletedTrip({ ...base, method: 'online', amountPaise: 20_000 });
    await prisma.payment.update({ where: { id: failedPay.paymentId }, data: { status: 'FAILED' } });

    // 5. prepayment captured but booking closed without refund
    const closed = await createBooking({ ...base, status: 'CANCELLED' });
    const prepay = await prisma.bookingPrepayment.create({
      data: {
        bookingId: closed.id,
        customerUserId: cust.id,
        amountPaise: 45_000,
        status: 'CAPTURED',
        provider: 'razorpay',
        pricingSnapshotJson: {},
        capturedAt: AT,
      },
    });

    // 6. payout stuck in PROCESSING for 8+ days
    const stuck = await prisma.driverPayout.create({
      data: {
        payoutRef: uniqueRef('PO-T05'),
        driverProfileId: drv.profileId,
        amountPaise: 1_000,
        status: 'PROCESSING',
        idempotencyKey: uniqueRef('idem-stuck'),
        providerName: 'manual',
        createdAt: new Date(Date.now() - 8 * 24 * 3600 * 1000),
      },
    });

    // 7. payout whose amount differs from its linked entries
    const badAmount = await prisma.driverPayout.create({
      data: {
        payoutRef: uniqueRef('PO-T05'),
        driverProfileId: drv.profileId,
        amountPaise: 5_000,
        status: 'SETTLED',
        idempotencyKey: uniqueRef('idem-bad'),
        providerName: 'manual',
        settledAt: AT,
        createdAt: AT,
      },
    });

    const report = await getReconciliationForQuery(QUERY);
    const find = (type: string, key: string, value: string) =>
      report.discrepancies.find(
        (d) => d.type === type && (d.refs as Record<string, string | undefined>)[key] === value
      );

    expect(find('PAYMENT_WITHOUT_LEDGER', 'paymentId', noLedger.paymentId)).toMatchObject({
      expectedPaise: 50_000,
      actualPaise: 0,
      refs: { paymentRef: noLedger.paymentRef, bookingRef: noLedger.bookingRef },
    });
    expect(find('REFUND_WITHOUT_ADJUSTMENT', 'refundId', missingAdj.refundId)).toMatchObject({
      expectedPaise: 10_000,
      refs: { paymentId: noAdj.paymentId },
    });
    // the same payment is not additionally reported as an adjustment amount mismatch
    expect(find('ADJUSTMENT_AMOUNT_MISMATCH', 'paymentId', noAdj.paymentId)).toBeUndefined();
    expect(find('LEDGER_AMOUNT_MISMATCH', 'paymentId', mismatch.paymentId)).toMatchObject({
      expectedPaise: 100_000,
      actualPaise: 90_000,
    });
    expect(find('ENTRY_SPLIT_MISMATCH', 'entryId', mismatch.entryId!)).toMatchObject({
      expectedPaise: 90_000,
      actualPaise: 100_000,
    });
    expect(find('LEDGER_WITHOUT_CAPTURED_PAYMENT', 'entryId', failedPay.entryId!)).toBeDefined();
    expect(find('PREPAYMENT_NOT_REFUNDED', 'prepaymentId', prepay.id)).toMatchObject({
      actualPaise: 45_000,
      refs: { bookingRef: closed.bookingRef },
    });
    expect(find('PAYOUT_STUCK', 'payoutId', stuck.id)).toBeDefined();
    expect(find('PAYOUT_AMOUNT_MISMATCH', 'payoutId', badAmount.id)).toMatchObject({
      expectedPaise: 5_000,
      actualPaise: 0,
    });

    expect(report.status).toBe('issues');
    expect(report.issueCount).toBeGreaterThanOrEqual(8);
    expect(report.issueCount).toBe(report.discrepancies.length);

    // CSV export carries the same ids and is formula-safe
    const { csv, filename } = await exportSettlementCsv({ type: 'discrepancies', ...QUERY });
    expect(filename).toBe('reconciliation-2020-03-15-to-2020-03-15.csv');
    expect(csv).toContain(noLedger.paymentId);
    expect(csv).toContain(missingAdj.refundId);
    expect(csv).toContain(prepay.id);
    expect(csv.split('\r\n')[0]).toContain('type,booking_ref,payment_id');
  });

  it('exports settlements and payouts CSV', async () => {
    const { drv } = await actors();
    await prisma.driverPayout.create({
      data: {
        payoutRef: uniqueRef('PO-T05'),
        driverProfileId: drv.profileId,
        amountPaise: 1_234,
        status: 'SETTLED',
        idempotencyKey: uniqueRef('idem-csv'),
        providerName: 'manual',
        manualReference: '=EVIL12345',
        settledAt: AT,
      },
    });
    const payouts = await exportSettlementCsv({ type: 'payouts' });
    expect(payouts.filename).toBe('settlements-payouts.csv');
    expect(payouts.csv).toContain("'=EVIL12345");
    const drivers = await exportSettlementCsv({ type: 'settlements' });
    expect(drivers.csv.split('\r\n')[0]).toContain('driver_profile_id');
  });
});
