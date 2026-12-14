import { describe, expect, it } from 'vitest';
import { ConflictError } from '@/shared/errors';
import {
  assertPayoutTransition,
  canTransitionPayout,
  createPayoutSchema,
  generatePayoutRef,
  isPayoutStuck,
  markPayoutFailedSchema,
  markPayoutPaidSchema,
  sumNetPaise,
  summarizeDiscrepancies,
} from '@/modules/administration/domain/settlement';

describe('payout state machine', () => {
  it('allows PROCESSING -> SETTLED / FAILED and PENDING -> anything open', () => {
    expect(canTransitionPayout('PROCESSING', 'SETTLED')).toBe(true);
    expect(canTransitionPayout('PROCESSING', 'FAILED')).toBe(true);
    expect(canTransitionPayout('PENDING', 'SETTLED')).toBe(true);
    expect(canTransitionPayout('PENDING', 'FAILED')).toBe(true);
  });

  it('never leaves SETTLED or FAILED, with clear conflict errors', () => {
    expect(canTransitionPayout('SETTLED', 'FAILED')).toBe(false);
    expect(canTransitionPayout('SETTLED', 'PROCESSING')).toBe(false);
    expect(canTransitionPayout('FAILED', 'SETTLED')).toBe(false);
    expect(() => assertPayoutTransition('SETTLED', 'FAILED')).toThrow(ConflictError);
    expect(() => assertPayoutTransition('SETTLED', 'FAILED')).toThrow(/already settled/);
    expect(() => assertPayoutTransition('SETTLED', 'SETTLED')).toThrow(/already settled/);
    expect(() => assertPayoutTransition('FAILED', 'SETTLED')).toThrow(/failed/);
    expect(() => assertPayoutTransition('PROCESSING', 'SETTLED')).not.toThrow();
  });
});

describe('generatePayoutRef', () => {
  it('formats PO-yyyymmdd-XXXXX using the IST date', () => {
    const ref = generatePayoutRef(new Date('2026-12-10T10:00:00Z'));
    expect(ref).toMatch(/^PO-20261210-[A-Z2-9]{5}$/);
    expect(generatePayoutRef(new Date('2026-12-10T19:00:00Z'))).toMatch(/^PO-20261211-/);
  });

  it('uses the supplied random source deterministically', () => {
    expect(generatePayoutRef(new Date('2026-01-02T05:00:00Z'), () => 0)).toBe('PO-20260102-AAAAA');
  });

  it('produces distinct refs', () => {
    const set = new Set(Array.from({ length: 50 }, () => generatePayoutRef()));
    expect(set.size).toBeGreaterThan(45);
  });
});

describe('payout input schemas', () => {
  it('requires a client idempotency key and rejects unknown fields', () => {
    expect(createPayoutSchema.safeParse({ driverProfileId: 'abc' }).success).toBe(false);
    expect(
      createPayoutSchema.safeParse({ driverProfileId: 'abc', idempotencyKey: 'short' }).success
    ).toBe(false);
    expect(
      createPayoutSchema.safeParse({
        driverProfileId: 'abc',
        idempotencyKey: 'po-12345678',
        extra: 1,
      }).success
    ).toBe(false);
    expect(
      createPayoutSchema.safeParse({ driverProfileId: 'abc', idempotencyKey: 'po-12345678' })
        .success
    ).toBe(true);
  });

  it('validates the manual bank reference length and charset', () => {
    expect(markPayoutPaidSchema.safeParse({ manualReference: 'UTR12' }).success).toBe(false);
    expect(markPayoutPaidSchema.safeParse({ manualReference: 'U'.repeat(41) }).success).toBe(false);
    expect(markPayoutPaidSchema.safeParse({ manualReference: 'UTR 123456' }).success).toBe(false);
    expect(markPayoutPaidSchema.safeParse({ manualReference: '=cmd|calc' }).success).toBe(false);
    const ok = markPayoutPaidSchema.parse({ manualReference: ' HDFC0123456789 ', notes: ' paid ' });
    expect(ok).toEqual({ manualReference: 'HDFC0123456789', notes: 'paid' });
  });

  it('requires a failure reason', () => {
    expect(markPayoutFailedSchema.safeParse({ reason: '' }).success).toBe(false);
    expect(markPayoutFailedSchema.safeParse({ reason: 'Bank rejected' }).success).toBe(true);
  });
});

describe('helpers', () => {
  it('sums net paise including negative adjustments', () => {
    expect(
      sumNetPaise([{ driverNetPaise: 8500 }, { driverNetPaise: 4250 }, { driverNetPaise: -1700 }])
    ).toBe(11050);
    expect(sumNetPaise([])).toBe(0);
  });

  it('flags payouts stuck in processing for more than 7 days', () => {
    const now = new Date('2026-12-20T00:00:00Z');
    expect(
      isPayoutStuck({ status: 'PROCESSING', createdAt: new Date('2026-12-12T00:00:00Z') }, now)
    ).toBe(true);
    expect(
      isPayoutStuck({ status: 'PROCESSING', createdAt: new Date('2026-12-14T00:00:00Z') }, now)
    ).toBe(false);
    expect(
      isPayoutStuck({ status: 'SETTLED', createdAt: new Date('2026-01-01T00:00:00Z') }, now)
    ).toBe(false);
  });

  it('summarises discrepancies', () => {
    expect(summarizeDiscrepancies([])).toEqual({ status: 'balanced', issueCount: 0 });
    expect(summarizeDiscrepancies([{ type: 'PAYOUT_STUCK', refs: {} }])).toEqual({
      status: 'issues',
      issueCount: 1,
    });
  });
});
