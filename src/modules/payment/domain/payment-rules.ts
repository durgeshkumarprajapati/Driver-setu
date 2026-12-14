import { randomInt } from 'node:crypto';
import type { PaymentStatus, RefundStatus } from '@/generated/prisma/client';
import { ConflictError, ValidationError } from '@/shared/errors';

export interface RefundDto {
  id: string;
  amountPaise: number;
  reason: string | null;
  status: RefundStatus;
  providerRefundId: string | null;
  processedAt: string | null;
  createdAt: string;
}

export interface PaymentDto {
  id: string;
  paymentRef: string;
  tripId: string;
  bookingId: string;
  bookingRef: string;
  amountPaise: number;
  refundedPaise: number;
  currency: string;
  status: PaymentStatus;
  provider: string;
  providerOrderId: string | null;
  providerPaymentId: string | null;
  pricingSnapshot: {
    baseHourlyPaise: number;
    durationHours: number;
    isDemoPricing: boolean;
    settingKey: string;
  };
  isDemoData: boolean;
  capturedAt: string | null;
  failedAt: string | null;
  failureReason: string | null;
  refunds: RefundDto[];
  createdAt: string;
  updatedAt: string;
}

const ALLOWED_PAYMENT_TRANSITIONS: Record<PaymentStatus, readonly PaymentStatus[]> = {
  CREATED: ['PENDING', 'AUTHORIZED', 'CAPTURED', 'FAILED'],
  PENDING: ['AUTHORIZED', 'CAPTURED', 'FAILED'],
  AUTHORIZED: ['CAPTURED', 'FAILED'],
  CAPTURED: ['REFUND_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED'],
  FAILED: ['PENDING'],
  REFUND_PENDING: ['PARTIALLY_REFUNDED', 'REFUNDED', 'CAPTURED'],
  PARTIALLY_REFUNDED: ['REFUND_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED'],
  REFUNDED: [],
};

export function assertValidPaymentTransition(from: PaymentStatus, to: PaymentStatus): void {
  if (from === to) return;
  if (!ALLOWED_PAYMENT_TRANSITIONS[from].includes(to)) {
    throw new ConflictError(`Cannot transition payment from ${from} to ${to}`);
  }
}

export function calculateTripPaymentAmountPaise(input: {
  baseHourlyPaise: number;
  durationHours: number;
}): number {
  if (!Number.isInteger(input.baseHourlyPaise) || input.baseHourlyPaise <= 0) {
    throw new ValidationError('Base hourly rate must be a positive integer in paise');
  }
  if (!Number.isInteger(input.durationHours) || input.durationHours <= 0) {
    throw new ValidationError('Duration hours must be a positive integer');
  }
  return input.baseHourlyPaise * input.durationHours;
}

export function validateRefundAmount(input: {
  capturedPaise: number;
  alreadyRefundedPaise: number;
  requestedPaise: number;
}): void {
  if (!Number.isInteger(input.requestedPaise) || input.requestedPaise <= 0) {
    throw new ValidationError('Refund amount must be a positive integer in paise');
  }
  if (input.alreadyRefundedPaise + input.requestedPaise > input.capturedPaise) {
    throw new ConflictError('Refund amount exceeds remaining captured payment balance');
  }
}

export function generatePaymentRef(): string {
  return `PAY-${randomInt(100_000, 1_000_000)}`;
}
