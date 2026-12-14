import { describe, expect, it } from 'vitest';
import { calculateFareCommissionBreakdownPaise } from '@/modules/payment/domain/fare-calculator';
import { hasPermission } from '@/shared/auth';

describe('Phase 12 financial & ledger integer-paise unit rules', () => {
  it('computes commission and net driver earnings in integer paise with exact conservation', () => {
    const cases = [
      { hourlyBasePaise: 29900, durationHours: 4, commissionBps: 1500 },
      { hourlyBasePaise: 34901, durationHours: 3, commissionBps: 1250 },
      { hourlyBasePaise: 19900, durationHours: 1, commissionBps: 500 },
      { hourlyBasePaise: 50000, durationHours: 8, commissionBps: 0 },
    ];

    for (const c of cases) {
      const res = calculateFareCommissionBreakdownPaise(c);
      expect(Number.isInteger(res.grossFarePaise)).toBe(true);
      expect(Number.isInteger(res.platformCommissionPaise)).toBe(true);
      expect(Number.isInteger(res.estimatedDriverPayoutPaise)).toBe(true);
      expect(res.platformCommissionPaise + res.estimatedDriverPayoutPaise).toBe(res.grossFarePaise);
    }
  });

  it('does not imply admin:operations:reconciliation:read from ordinary ADMIN role', () => {
    expect(hasPermission('ADMIN', 'admin:access')).toBe(true);
    expect(hasPermission('ADMIN', 'admin:operations:reconciliation:read')).toBe(false);
    expect(hasPermission('CUSTOMER', 'admin:operations:reconciliation:read')).toBe(false);
    expect(hasPermission('DRIVER', 'admin:operations:reconciliation:read')).toBe(false);
  });
});
