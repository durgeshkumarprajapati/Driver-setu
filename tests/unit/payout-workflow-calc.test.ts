import { describe, expect, it } from 'vitest';
import {
  bulkPayoutIdempotencyKey,
  computePayout,
  selectCashDuesRecovery,
  type CashDueEntry,
} from '@/modules/payout-workflow/domain/payout-calc';
import { idempotencyKeySchema } from '@/modules/administration/domain/settlement';

const due = (id: string, commissionPaise: number, day: number): CashDueEntry => ({
  id,
  commissionPaise,
  createdAt: new Date(Date.UTC(2026, 11, day)),
});

describe('selectCashDuesRecovery', () => {
  it('recovers oldest first, whole entries, regardless of input order', () => {
    const r = selectCashDuesRecovery(
      [due('c', 300, 3), due('a', 100, 1), due('b', 200, 2)],
      10_000
    );
    expect(r.recoveredIds).toEqual(['a', 'b', 'c']);
    expect(r.recoveredPaise).toBe(600);
    expect(r.carriedOverIds).toEqual([]);
  });

  it('recovers entries while the running total fits and carries the rest over', () => {
    const r = selectCashDuesRecovery([due('a', 400, 1), due('b', 400, 2), due('c', 400, 3)], 1_000);
    expect(r.recoveredIds).toEqual(['a', 'b']);
    expect(r.recoveredPaise).toBe(800);
    expect(r.carriedOverIds).toEqual(['c']);
    expect(r.carriedOverPaise).toBe(400);
  });

  it('never splits an entry: an entry larger than the balance stays outstanding', () => {
    const r = selectCashDuesRecovery([due('a', 1_500, 1)], 1_000);
    expect(r.recoveredIds).toEqual([]);
    expect(r.recoveredPaise).toBe(0);
    expect(r.carriedOverPaise).toBe(1_500);
  });

  it('stops at the first entry that does not fit: a younger due never jumps the queue', () => {
    const r = selectCashDuesRecovery([due('a', 900, 1), due('b', 500, 2), due('c', 50, 3)], 1_000);
    expect(r.recoveredIds).toEqual(['a']);
    expect(r.carriedOverIds).toEqual(['b', 'c']);
  });

  it('recovers exactly up to the balance (<= is allowed)', () => {
    const r = selectCashDuesRecovery([due('a', 600, 1), due('b', 400, 2)], 1_000);
    expect(r.recoveredPaise).toBe(1_000);
    expect(r.carriedOverIds).toEqual([]);
  });

  it('recovers nothing when the balance is zero or negative', () => {
    expect(selectCashDuesRecovery([due('a', 10, 1)], 0).recoveredIds).toEqual([]);
    expect(selectCashDuesRecovery([due('a', 10, 1)], -500).recoveredIds).toEqual([]);
    expect(selectCashDuesRecovery([due('a', 10, 1)], -500).carriedOverPaise).toBe(10);
  });

  it('breaks createdAt ties by id so the choice is deterministic', () => {
    const same = new Date('2026-12-01T00:00:00Z');
    const r = selectCashDuesRecovery(
      [
        { id: 'b', commissionPaise: 100, createdAt: same },
        { id: 'a', commissionPaise: 100, createdAt: same },
      ],
      100
    );
    expect(r.recoveredIds).toEqual(['a']);
  });

  it('ignores zero-commission entries (no money to recover)', () => {
    const r = selectCashDuesRecovery([due('z', 0, 1), due('a', 100, 2)], 1_000);
    expect(r.recoveredIds).toEqual(['a']);
  });

  it('does not mutate its input', () => {
    const input = [due('b', 1, 2), due('a', 1, 1)];
    selectCashDuesRecovery(input, 5);
    expect(input.map((e) => e.id)).toEqual(['b', 'a']);
  });
});

describe('computePayout (payout formula)', () => {
  it('amount = online net + fees - recovered dues', () => {
    const c = computePayout({
      onlineNetPaise: 102_000,
      feeNetPaise: 8_500,
      cashDues: [due('a', 9_000, 1)],
    });
    expect(c.availablePaise).toBe(110_500);
    expect(c.cashDuesRecoveredPaise).toBe(9_000);
    expect(c.amountPaise).toBe(101_500);
    expect(c.payable).toBe(true);
  });

  it('includes fees in the balance that dues may be recovered from', () => {
    const c = computePayout({
      onlineNetPaise: 0,
      feeNetPaise: 8_500,
      cashDues: [due('a', 8_000, 1)],
    });
    expect(c.amountPaise).toBe(500);
    expect(c.payable).toBe(true);
  });

  it('never goes below zero; dues larger than the balance carry over', () => {
    const c = computePayout({
      onlineNetPaise: 5_000,
      feeNetPaise: 0,
      cashDues: [due('a', 9_000, 1)],
    });
    expect(c.cashDuesRecoveredPaise).toBe(0);
    expect(c.cashDuesCarriedOverPaise).toBe(9_000);
    expect(c.amountPaise).toBe(5_000);
  });

  it('is not payable when dues absorb the whole balance', () => {
    const c = computePayout({
      onlineNetPaise: 9_000,
      feeNetPaise: 0,
      cashDues: [due('a', 9_000, 1)],
    });
    expect(c.amountPaise).toBe(0);
    expect(c.payable).toBe(false);
  });

  it('is not payable with a negative balance (refund adjustments exceed earnings); dues untouched', () => {
    const c = computePayout({
      onlineNetPaise: -4_000,
      feeNetPaise: 1_000,
      cashDues: [due('a', 10, 1)],
    });
    expect(c.availablePaise).toBe(-3_000);
    expect(c.recoveredIds).toEqual([]);
    expect(c.amountPaise).toBe(-3_000);
    expect(c.payable).toBe(false);
  });

  it('keeps refund adjustments in the online net (102000 example)', () => {
    // 85000 + 34000 - 17000 online, cash commission 9000
    const c = computePayout({
      onlineNetPaise: 85_000 + 34_000 - 17_000,
      feeNetPaise: 0,
      cashDues: [due('cash', 9_000, 1)],
    });
    expect(c.amountPaise).toBe(93_000);
  });
});

describe('bulk idempotency key', () => {
  it('is deterministic per IST day and driver and passes the key schema', () => {
    const key = bulkPayoutIdempotencyKey('2026-12-10', 'ckabc123def456ghi789jkl01');
    expect(key).toBe('bulk-2026-12-10-ckabc123def456ghi789jkl01');
    expect(key).toBe(bulkPayoutIdempotencyKey('2026-12-10', 'ckabc123def456ghi789jkl01'));
    expect(key).not.toBe(bulkPayoutIdempotencyKey('2026-12-11', 'ckabc123def456ghi789jkl01'));
    expect(idempotencyKeySchema.safeParse(key).success).toBe(true);
  });
});
