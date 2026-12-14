import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { ConflictError } from '@/shared/errors';
import { istDateKey } from '@/modules/administration/domain/analytics';

export type PayoutStatus = 'PENDING' | 'PROCESSING' | 'SETTLED' | 'FAILED';

/** SETTLED and FAILED are terminal: a failed payout is never revived, its entries are re-batched. */
const TRANSITIONS: Record<PayoutStatus, readonly PayoutStatus[]> = {
  PENDING: ['PROCESSING', 'SETTLED', 'FAILED'],
  PROCESSING: ['SETTLED', 'FAILED'],
  SETTLED: [],
  FAILED: [],
};

export function canTransitionPayout(from: PayoutStatus, to: PayoutStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertPayoutTransition(from: PayoutStatus, to: PayoutStatus): void {
  if (canTransitionPayout(from, to)) return;
  if (from === to) {
    throw new ConflictError(`Payout is already ${from.toLowerCase()}`);
  }
  if (from === 'SETTLED') {
    throw new ConflictError('Payout is already settled and cannot be changed');
  }
  if (from === 'FAILED') {
    throw new ConflictError('Payout has failed; create a new payout to re-batch its entries');
  }
  throw new ConflictError(`Payout cannot move from ${from} to ${to}`);
}

const REF_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** PO-<yyyymmdd (IST)>-<5 chars>, e.g. PO-20261210-K7QX2. */
export function generatePayoutRef(
  now: Date = new Date(),
  random: (max: number) => number = (max) => randomInt(max)
): string {
  const date = istDateKey(now).replace(/-/g, '');
  let suffix = '';
  for (let i = 0; i < 5; i += 1) {
    suffix += REF_ALPHABET[random(REF_ALPHABET.length)];
  }
  return `PO-${date}-${suffix}`;
}

export function sumNetPaise(entries: readonly { driverNetPaise: number }[]): number {
  return entries.reduce((acc, e) => acc + e.driverNetPaise, 0);
}

export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8, 'Idempotency key is too short')
  .max(100, 'Idempotency key is too long')
  .regex(/^[A-Za-z0-9._:-]+$/, 'Idempotency key has invalid characters');

export const createPayoutSchema = z
  .object({
    driverProfileId: z.string().trim().min(1).max(60),
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();

export const markPayoutPaidSchema = z
  .object({
    manualReference: z
      .string()
      .trim()
      .min(6, 'Bank reference must be 6 to 40 characters')
      .max(40, 'Bank reference must be 6 to 40 characters')
      .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/, 'Bank reference may use letters, digits and . _ / -'),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export const markPayoutFailedSchema = z
  .object({
    reason: z.string().trim().min(3, 'Reason is required').max(300),
  })
  .strict();

export type CreatePayoutInput = z.infer<typeof createPayoutSchema>;
export type MarkPayoutPaidInput = z.infer<typeof markPayoutPaidSchema>;
export type MarkPayoutFailedInput = z.infer<typeof markPayoutFailedSchema>;

export const STUCK_PAYOUT_DAYS = 7;

export function isPayoutStuck(
  payout: { status: PayoutStatus; createdAt: Date },
  now: Date = new Date()
): boolean {
  if (payout.status !== 'PROCESSING' && payout.status !== 'PENDING') return false;
  return now.getTime() - payout.createdAt.getTime() > STUCK_PAYOUT_DAYS * 24 * 60 * 60 * 1000;
}

export const DISCREPANCY_TYPES = [
  'PAYMENT_WITHOUT_LEDGER',
  'LEDGER_WITHOUT_CAPTURED_PAYMENT',
  'REFUND_WITHOUT_ADJUSTMENT',
  'LEDGER_AMOUNT_MISMATCH',
  'ADJUSTMENT_AMOUNT_MISMATCH',
  'ENTRY_SPLIT_MISMATCH',
  'PREPAYMENT_NOT_REFUNDED',
  'PAYOUT_STUCK',
  'PAYOUT_AMOUNT_MISMATCH',
  'FEE_WITHOUT_RETAINED_FEE',
  'RECOVERED_DUES_ON_FAILED_PAYOUT',
  'CASH_DUES_RECOVERED_TWICE',
] as const;
export type DiscrepancyType = (typeof DISCREPANCY_TYPES)[number];

export interface Discrepancy {
  type: DiscrepancyType;
  /** Ids the admin can search for; only the keys that apply are present. (entryId also carries a cancellation-fee id.) */
  refs: Partial<
    Record<
      | 'paymentId'
      | 'paymentRef'
      | 'entryId'
      | 'refundId'
      | 'prepaymentId'
      | 'payoutId'
      | 'payoutRef'
      | 'bookingRef',
      string
    >
  >;
  expectedPaise?: number;
  actualPaise?: number;
}

export interface ReconciliationStatus {
  status: 'balanced' | 'issues';
  issueCount: number;
}

export function summarizeDiscrepancies(items: readonly Discrepancy[]): ReconciliationStatus {
  return { status: items.length === 0 ? 'balanced' : 'issues', issueCount: items.length };
}
