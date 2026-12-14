import type { BookingStatus, TripStatus } from '@/generated/prisma/client';

/**
 * Booking policy engine: pure rules (no IO). All money is integer paise.
 *
 * Owner decisions (docs/AGENT_BRIEF_LAUNCH.md, decisions 2 and 3):
 *  - customer cancels free until `freeCancelHoursBeforeStart` before the start;
 *  - inside that window (or on a confirmed customer no-show) a fee of `lateCancelFeePercent` of the prepaid
 *    amount is kept for the driver (commission applies) and the remainder is refunded;
 *  - driver no-show / driver cancel: full refund, plus a strike for the driver when inside the window;
 *  - unanswered paid requests expire at min(paid + expiry minutes, start - before-start minutes).
 */

export const POLICY_SETTING_KEYS = {
  freeCancelHoursBeforeStart: 'booking.policy.free_cancel_hours_before_start',
  lateCancelFeePercent: 'booking.policy.late_cancel_fee_percent',
  noShowWaitMinutes: 'booking.policy.no_show_wait_minutes',
  paidRequestExpiryMinutes: 'booking.policy.paid_request_expiry_minutes',
  paidRequestExpiryBeforeStartMinutes: 'booking.policy.paid_request_expiry_before_start_minutes',
} as const;

export type PolicyField = keyof typeof POLICY_SETTING_KEYS;

export interface BookingPolicySettings {
  freeCancelHoursBeforeStart: number;
  lateCancelFeePercent: number;
  noShowWaitMinutes: number;
  paidRequestExpiryMinutes: number;
  paidRequestExpiryBeforeStartMinutes: number;
}

export const DEFAULT_BOOKING_POLICY: Readonly<BookingPolicySettings> = Object.freeze({
  freeCancelHoursBeforeStart: 2,
  lateCancelFeePercent: 20,
  noShowWaitMinutes: 20,
  paidRequestExpiryMinutes: 120,
  paidRequestExpiryBeforeStartMinutes: 60,
});

export const POLICY_BOUNDS: Readonly<Record<PolicyField, { min: number; max: number }>> =
  Object.freeze({
    freeCancelHoursBeforeStart: { min: 0, max: 72 },
    lateCancelFeePercent: { min: 0, max: 50 },
    noShowWaitMinutes: { min: 5, max: 120 },
    paidRequestExpiryMinutes: { min: 15, max: 1440 },
    paidRequestExpiryBeforeStartMinutes: { min: 0, max: 1440 },
  });

export const POLICY_FIELDS = Object.keys(POLICY_SETTING_KEYS) as PolicyField[];

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** A stored value is used only when it is an integer inside the bounds; anything else falls back to the default. */
export function sanitizePolicyValue(field: PolicyField, raw: unknown): number {
  const { min, max } = POLICY_BOUNDS[field];
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= min && raw <= max
    ? raw
    : DEFAULT_BOOKING_POLICY[field];
}

/** fee = floor(prepaidPaise * percent / 100). Never negative, never above the prepaid amount. */
export function computeFeePaise(prepaidPaise: number, percent: number): number {
  if (!Number.isInteger(prepaidPaise) || prepaidPaise <= 0) return 0;
  const p = Math.min(Math.max(Math.trunc(percent), 0), 100);
  return Math.min(Math.floor((prepaidPaise * p) / 100), prepaidPaise);
}

/** The last instant at which a cancellation is still free: start - freeHours. */
export function freeCancelDeadline(scheduledStartAt: Date, freeHours: number): Date {
  return new Date(scheduledStartAt.getTime() - freeHours * HOUR_MS);
}

/** Free when now <= start - freeHours (the boundary instant itself is still free). */
export function isInsideFreeCancelWindow(
  scheduledStartAt: Date,
  now: Date,
  freeHours: number
): boolean {
  return now.getTime() <= freeCancelDeadline(scheduledStartAt, freeHours).getTime();
}

export type CancelReasonCode =
  | 'FREE_NOT_ACCEPTED'
  | 'FREE_WINDOW'
  | 'LATE_FEE'
  | 'LATE_NO_FEE'
  | 'NOT_CANCELLABLE'
  | 'TRIP_STARTED'
  | 'AFTER_START';

export interface CancelEvaluation {
  /** False when the booking cannot be cancelled at all (409). */
  allowed: boolean;
  /** True when cancelling costs the customer nothing. */
  free: boolean;
  /** Inside the late window of an accepted booking (endReason CUSTOMER_LATE_CANCELLED), fee or not. */
  late: boolean;
  feePaise: number;
  refundPaise: number;
  reasonCode: CancelReasonCode;
}

export interface CancelEvaluationInput {
  status: BookingStatus;
  tripStatus: TripStatus | null;
  /** Amount held from a CAPTURED prepayment; null for cash / unpaid bookings (nothing to retain). */
  prepaidPaise: number | null;
  scheduledStartAt: Date;
  now: Date;
  settings: Pick<BookingPolicySettings, 'freeCancelHoursBeforeStart' | 'lateCancelFeePercent'>;
}

export function evaluateCustomerCancel(input: CancelEvaluationInput): CancelEvaluation {
  const none = (reasonCode: CancelReasonCode): CancelEvaluation => ({
    allowed: false,
    free: false,
    late: false,
    feePaise: 0,
    refundPaise: input.prepaidPaise ?? 0,
    reasonCode,
  });
  if (input.status !== 'REQUESTED' && input.status !== 'ACCEPTED') return none('NOT_CANCELLABLE');
  if (input.tripStatus === 'TRIP_IN_PROGRESS' || input.tripStatus === 'TRIP_COMPLETED') {
    return none('TRIP_STARTED');
  }
  const prepaid = input.prepaidPaise ?? 0;
  if (input.status === 'REQUESTED') {
    return {
      allowed: true,
      free: true,
      late: false,
      feePaise: 0,
      refundPaise: prepaid,
      reasonCode: 'FREE_NOT_ACCEPTED',
    };
  }
  if (input.now.getTime() >= input.scheduledStartAt.getTime()) return none('AFTER_START');
  if (
    isInsideFreeCancelWindow(
      input.scheduledStartAt,
      input.now,
      input.settings.freeCancelHoursBeforeStart
    )
  ) {
    return {
      allowed: true,
      free: true,
      late: false,
      feePaise: 0,
      refundPaise: prepaid,
      reasonCode: 'FREE_WINDOW',
    };
  }
  const feePaise =
    input.prepaidPaise === null
      ? 0
      : computeFeePaise(input.prepaidPaise, input.settings.lateCancelFeePercent);
  return {
    allowed: true,
    free: feePaise === 0,
    late: true,
    feePaise,
    refundPaise: prepaid - feePaise,
    reasonCode: feePaise > 0 ? 'LATE_FEE' : 'LATE_NO_FEE',
  };
}

/** A driver who cancels an accepted booking within `freeHours` of the start (or later) earns a strike. */
export function driverCancelEarnsStrike(
  scheduledStartAt: Date,
  now: Date,
  freeHours: number
): boolean {
  return !isInsideFreeCancelWindow(scheduledStartAt, now, freeHours);
}

export type NoShowReasonCode =
  | 'ALLOWED'
  | 'NOT_ACCEPTED'
  | 'NOT_ARRIVED'
  | 'DRIVER_ARRIVED'
  | 'WAIT_NOT_ELAPSED'
  | 'ALREADY_REPORTED';

export interface NoShowEligibility {
  allowed: boolean;
  reasonCode: NoShowReasonCode;
  /** When the report becomes possible (only for WAIT_NOT_ELAPSED / ALLOWED). */
  availableAt: Date | null;
  /** Whole minutes still to wait, rounded UP (0 when allowed). */
  remainingMinutes: number;
}

function waitResult(availableAt: Date, now: Date): NoShowEligibility {
  const ms = availableAt.getTime() - now.getTime();
  if (ms <= 0) return { allowed: true, reasonCode: 'ALLOWED', availableAt, remainingMinutes: 0 };
  return {
    allowed: false,
    reasonCode: 'WAIT_NOT_ELAPSED',
    availableAt,
    remainingMinutes: Math.ceil(ms / MINUTE_MS),
  };
}

const blocked = (reasonCode: NoShowReasonCode): NoShowEligibility => ({
  allowed: false,
  reasonCode,
  availableAt: null,
  remainingMinutes: 0,
});

/** Driver reports that the customer did not show up: needs ARRIVED + waitMinutes since arrivedAt. */
export function evaluateCustomerNoShowReport(input: {
  bookingStatus: BookingStatus;
  tripStatus: TripStatus | null;
  arrivedAt: Date | null;
  now: Date;
  waitMinutes: number;
}): NoShowEligibility {
  if (input.bookingStatus !== 'ACCEPTED') return blocked('NOT_ACCEPTED');
  if (input.tripStatus !== 'DRIVER_ARRIVED' || !input.arrivedAt) return blocked('NOT_ARRIVED');
  return waitResult(new Date(input.arrivedAt.getTime() + input.waitMinutes * MINUTE_MS), input.now);
}

/** Customer reports that the driver never came: needs now >= start + waitMinutes and no arrival. */
export function evaluateDriverNoShowReport(input: {
  bookingStatus: BookingStatus;
  tripStatus: TripStatus | null;
  scheduledStartAt: Date;
  now: Date;
  waitMinutes: number;
}): NoShowEligibility {
  if (input.bookingStatus !== 'ACCEPTED') return blocked('NOT_ACCEPTED');
  if (
    input.tripStatus === 'DRIVER_ARRIVED' ||
    input.tripStatus === 'TRIP_IN_PROGRESS' ||
    input.tripStatus === 'TRIP_COMPLETED'
  ) {
    return blocked('DRIVER_ARRIVED');
  }
  return waitResult(
    new Date(input.scheduledStartAt.getTime() + input.waitMinutes * MINUTE_MS),
    input.now
  );
}

/**
 * Unanswered paid request expiry = min(paidAt + expiryMinutes, scheduledStart - beforeStartMinutes).
 * `paidAt` is the moment the prepayment was captured (createdAt as a fallback).
 */
export function computeUnansweredExpiryAt(input: {
  paidAt: Date;
  scheduledStartAt: Date;
  expiryMinutes: number;
  beforeStartMinutes: number;
}): Date {
  const byAge = input.paidAt.getTime() + input.expiryMinutes * MINUTE_MS;
  const byStart = input.scheduledStartAt.getTime() - input.beforeStartMinutes * MINUTE_MS;
  return new Date(Math.min(byAge, byStart));
}

export interface CommissionSnapshot {
  bps: number;
  isDemoDerived: boolean;
  settingKey: string;
}

export const COMMISSION_DEMO_KEY = 'pricing.demo.platform_commission_bps';
export const COMMISSION_COMMERCIAL_KEY = 'pricing.commercial.platform_commission_bps';

const validBps = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 5000;

/**
 * Same selection rule as the earnings ledger (recordDriverEarningLedgerInTx): the approved commercial
 * commission wins; otherwise the demo setting; otherwise 1500 bps.
 */
export function resolveCommissionSnapshot(
  demoJson: unknown,
  commercialJson: unknown
): CommissionSnapshot {
  const c = commercialJson as { approved?: boolean; basisPoints?: number } | null;
  if (c?.approved === true && validBps(c.basisPoints)) {
    return { bps: c.basisPoints, isDemoDerived: false, settingKey: COMMISSION_COMMERCIAL_KEY };
  }
  const d = (demoJson as { basisPoints?: number } | null)?.basisPoints;
  return {
    bps: validBps(d) ? d : 1500,
    isDemoDerived: true,
    settingKey: COMMISSION_DEMO_KEY,
  };
}

/** commission = floor(fee * bps / 10000); driverNet = fee - commission. */
export function splitFee(feePaise: number, bps: number) {
  const commissionPaise = Math.floor((feePaise * bps) / 10_000);
  return { commissionPaise, driverNetPaise: feePaise - commissionPaise };
}
