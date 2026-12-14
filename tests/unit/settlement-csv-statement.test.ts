import { describe, expect, it } from 'vitest';
import { buildCsv, csvCell, csvResponseHeaders } from '@/modules/administration/domain/csv';
import {
  buildDiscrepanciesCsv,
  buildPayoutsCsv,
  buildSettlementDriversCsv,
} from '@/modules/administration/domain/report-csv';
import {
  buildStatementCsv,
  computeStatementTotals,
  parseStatementRange,
  statementQuerySchema,
} from '@/modules/driver/domain/statement';

describe('CSV builders', () => {
  it('neutralises formula injection in string cells only', () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell('+91')).toBe("'+91");
    expect(csvCell('-cmd')).toBe("'-cmd");
    expect(csvCell('@x')).toBe("'@x");
    expect(csvCell('\tx')).toBe("'\tx");
    expect(csvCell(-500)).toBe('-500');
    expect(csvCell(null)).toBe('');
    expect(csvCell(true)).toBe('true');
  });

  it('quotes commas, quotes and newlines', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('x\ny')).toBe('"x\ny"');
    expect(csvCell('=A,B')).toBe(`"'=A,B"`);
    expect(
      buildCsv([
        ['a', 1],
        ['b', null],
      ])
    ).toBe('a,1\r\nb,\r\n');
  });

  it('builds safe download headers', () => {
    const h = csvResponseHeaders('a b/../c".csv');
    expect(h['Content-Disposition']).toBe('attachment; filename="a_b_.._c_.csv"');
    expect(h['Content-Type']).toContain('text/csv');
    expect(h['Cache-Control']).toBe('no-store');
  });

  it('sanitises user-controlled names in settlement exports', () => {
    const csv = buildSettlementDriversCsv([
      {
        driverProfileId: 'd1',
        name: '=HYPERLINK("http://x")',
        mobile: '+919900000000',
        pendingNetPaise: 100,
        pendingEntryCount: 1,
        oldestPendingAt: null,
        cashCommissionDuePaise: 0,
        openPayout: null,
      },
    ]);
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(csv).toContain("'+919900000000");
    const payouts = buildPayoutsCsv([
      {
        payoutRef: 'PO-1',
        driverProfileId: 'd1',
        driverName: 'A',
        amountPaise: 5,
        status: 'SETTLED',
        providerName: 'manual',
        manualReference: '@evil',
        notes: '-1+1',
        failureReason: null,
        entryCount: 1,
        createdAt: 'c',
        settledAt: 's',
      },
    ]);
    expect(payouts).toContain("'@evil");
    expect(payouts).toContain("'-1+1");
  });

  it('exports discrepancy ids and amounts', () => {
    const csv = buildDiscrepanciesCsv([
      {
        type: 'PAYMENT_WITHOUT_LEDGER',
        refs: { paymentId: 'p1', paymentRef: 'PAY-1' },
        expectedPaise: 100,
        actualPaise: 0,
      },
    ]);
    expect(csv.split('\r\n')[1]).toBe('PAYMENT_WITHOUT_LEDGER,,p1,PAY-1,,,,,,100,0');
  });
});

describe('driver statement', () => {
  it('computes totals from ledger rows in integer paise', () => {
    const totals = computeStatementTotals([
      {
        entryType: 'EARNING',
        status: 'PENDING_SETTLEMENT',
        grossAmountPaise: 10000,
        commissionPaise: 1500,
        driverNetPaise: 8500,
      },
      {
        entryType: 'EARNING',
        status: 'SETTLED',
        grossAmountPaise: 20000,
        commissionPaise: 3000,
        driverNetPaise: 17000,
      },
      {
        entryType: 'EARNING',
        status: 'CASH_COLLECTED',
        grossAmountPaise: 6000,
        commissionPaise: 900,
        driverNetPaise: 5100,
      },
      {
        entryType: 'REFUND_ADJUSTMENT',
        status: 'ADJUSTED',
        grossAmountPaise: -4000,
        commissionPaise: -600,
        driverNetPaise: -3400,
      },
    ]);
    expect(totals).toEqual({
      grossPaise: 36000,
      commissionPaise: 5400,
      netOnlinePaise: 25500,
      cashCollectedPaise: 6000,
      cashCommissionDuePaise: 900,
      refundAdjustmentsPaise: -3400,
    });
  });

  it('returns zeros for an empty period', () => {
    expect(computeStatementTotals([]).grossPaise).toBe(0);
  });

  it('limits periods to this month, last month or custom', () => {
    const now = new Date('2026-12-10T10:00:00Z');
    expect(parseStatementRange({}, now).preset).toBe('this_month');
    expect(parseStatementRange({ preset: 'last_month' }, now).from).toBe('2026-11-01');
    expect(() => parseStatementRange({ preset: '7d' }, now)).toThrow();
    expect(() =>
      parseStatementRange({ preset: 'custom', from: '2026-12-02', to: '2026-12-01' }, now)
    ).toThrow();
    expect(statementQuerySchema.safeParse({ period: 'this_month', x: 1 }).success).toBe(false);
  });

  it('builds a statement CSV with totals, ledger and payouts', () => {
    const csv = buildStatementCsv({
      range: { from: '2026-12-01', to: '2026-12-31' },
      totals: {
        grossPaise: 10000,
        commissionPaise: 1500,
        netOnlinePaise: 8500,
        cashCollectedPaise: 0,
        cashCommissionDuePaise: 0,
        refundAdjustmentsPaise: -100,
        pendingSettlementPaise: 8400,
        settledInPeriodPaise: 0,
      },
      entries: [
        {
          tripDate: '2026-12-02',
          bookingRef: '=BK1',
          paymentMethod: 'ONLINE',
          entryType: 'EARNING',
          grossAmountPaise: 10000,
          commissionPaise: 1500,
          driverNetPaise: 8500,
          status: 'PENDING_SETTLEMENT',
        },
      ],
      payouts: [
        {
          payoutRef: 'PO-1',
          amountPaise: 5,
          status: 'SETTLED',
          settledAt: 's',
          manualReference: 'UTR123456',
        },
      ],
    });
    const lines = csv.split('\r\n');
    expect(lines).toContain('refund_adjustments,-100');
    expect(lines).toContain('pending_settlement,8400');
    expect(lines).toContain("2026-12-02,'=BK1,ONLINE,EARNING,10000,1500,8500,PENDING_SETTLEMENT");
    expect(lines).toContain('PO-1,5,SETTLED,s,UTR123456');
  });
});
