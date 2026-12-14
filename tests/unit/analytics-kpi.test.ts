import { describe, expect, it } from 'vitest';
import {
  averageFarePaise,
  completionRate,
  computeDeltas,
  deltaPercent,
  isEmptyKpis,
  type AnalyticsKpis,
} from '@/modules/administration/domain/analytics';
import { buildAnalyticsCsv } from '@/modules/administration/domain/report-csv';

const zero: AnalyticsKpis = {
  bookingsRequested: 0,
  bookingsAccepted: 0,
  bookingsCompleted: 0,
  bookingsCancelled: 0,
  bookingsRejected: 0,
  completionRate: null,
  gmvPaise: 0,
  refundsPaise: 0,
  refundsCount: 0,
  commissionPaise: 0,
  driverNetPayablePaise: 0,
  cashPaise: 0,
  cashTrips: 0,
  onlinePaise: 0,
  onlineTrips: 0,
  averageFarePaise: 0,
  newCustomers: 0,
  newDrivers: 0,
  activeDrivers: 0,
  prepayPaid: 0,
  prepayRefunded: 0,
  prepayExpired: 0,
};

describe('KPI math', () => {
  it('computes completion rate and guards division by zero', () => {
    expect(completionRate(0, 0, 0)).toBeNull();
    expect(completionRate(3, 1, 0)).toBe(0.75);
    expect(completionRate(0, 2, 2)).toBe(0);
    expect(completionRate(5, 0, 0)).toBe(1);
  });

  it('computes percent deltas', () => {
    expect(deltaPercent(110, 100)).toBe(10);
    expect(deltaPercent(90, 100)).toBe(-10);
    expect(deltaPercent(1, 3)).toBe(-66.7);
    expect(deltaPercent(0, 0)).toBe(0);
    expect(deltaPercent(5, 0)).toBeNull();
    expect(deltaPercent(-50, -100)).toBe(50);
  });

  it('computes average fare in whole paise', () => {
    expect(averageFarePaise(0, 0)).toBe(0);
    expect(averageFarePaise(100001, 2)).toBe(50001);
    expect(averageFarePaise(1000, 3)).toBe(333);
  });

  it('computes deltas across all tracked keys', () => {
    const cur = { ...zero, gmvPaise: 2000, bookingsRequested: 4 };
    const prev = { ...zero, gmvPaise: 1000 };
    const d = computeDeltas(cur, prev);
    expect(d.gmvPaise).toBe(100);
    expect(d.bookingsRequested).toBeNull();
    expect(d.refundsPaise).toBe(0);
  });

  it('detects an empty period', () => {
    expect(isEmptyKpis(zero)).toBe(true);
    expect(isEmptyKpis({ ...zero, gmvPaise: 1 })).toBe(false);
  });
});

describe('analytics CSV', () => {
  it('exports KPI summary and daily series with CRLF rows', () => {
    const csv = buildAnalyticsCsv({
      range: { from: '2026-12-01', to: '2026-12-02' },
      previousRange: { from: '2026-11-29', to: '2026-11-30' },
      includeDemo: false,
      kpis: { ...zero, gmvPaise: 5000, completionRate: 0.5 },
      previous: zero,
      deltas: { gmvPaise: null },
      snapshot: { pendingSettlementLiabilityPaise: 100, cashCommissionDuePaise: 0 },
      daily: [
        { date: '2026-12-01', bookings: 1, completed: 1, gmvPaise: 5000, commissionPaise: 750 },
        { date: '2026-12-02', bookings: 0, completed: 0, gmvPaise: 0, commissionPaise: 0 },
      ],
    });
    const lines = csv.trimEnd().split('\r\n');
    expect(lines).toContain('metric,current,previous,delta_percent');
    expect(lines).toContain('gmv_paise,5000,0,');
    expect(lines).toContain('completion_rate_percent,50,,');
    expect(lines).toContain('date,bookings,completed,gmv_paise,commission_paise');
    expect(lines).toContain('2026-12-01,1,1,5000,750');
    expect(lines).toContain('Include demo data,false');
  });
});
