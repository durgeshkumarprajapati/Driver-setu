import type { BookingPrepaymentStatus, RefundStatus } from '@/generated/prisma/client';

/** Customer-facing refund lifecycle (normalised across the two places refunds are stored). */
export type RefundTrackingStatus = 'INITIATED' | 'REFUNDED' | 'FAILED';

export type RefundReasonCode =
  'DRIVER_DECLINED' | 'CUSTOMER_CANCELLED' | 'PAYMENT_CLOSED_BOOKING' | 'OTHER';

export type RefundSource = 'PAYMENT_REFUND' | 'BOOKING_PREPAYMENT';

export interface RefundTrackingDto {
  /** Refund row id, or `prepay:<prepaymentId>` for booking prepayment refunds. */
  id: string;
  source: RefundSource;
  bookingId: string;
  bookingRef: string;
  amountPaise: number;
  status: RefundTrackingStatus;
  reasonCode: RefundReasonCode;
  initiatedAt: string;
  processedAt: string | null;
  destination: 'ORIGINAL_PAYMENT_METHOD';
}

export interface RefundTrackingSummary {
  totalRefundedPaise: number;
  pendingPaise: number;
  failedPaise: number;
  count: number;
}

export function mapRefundStatus(status: RefundStatus): RefundTrackingStatus {
  switch (status) {
    case 'PROCESSED':
      return 'REFUNDED';
    case 'FAILED':
      return 'FAILED';
    default:
      return 'INITIATED';
  }
}

/**
 * Only REFUND_PENDING / REFUNDED prepayments are refunds; CREATED / CAPTURED / EXPIRED are not
 * (returns null). A failed provider call keeps the prepayment REFUND_PENDING and it is retried
 * automatically, so a prepayment refund is never reported as FAILED.
 */
export function mapPrepaymentRefundStatus(
  status: BookingPrepaymentStatus
): RefundTrackingStatus | null {
  if (status === 'REFUND_PENDING') return 'INITIATED';
  if (status === 'REFUNDED') return 'REFUNDED';
  return null;
}

/** Maps the free-text reasons written by the booking/payment flows to a stable code. */
export function mapRefundReasonCode(reason: string | null | undefined): RefundReasonCode {
  const r = (reason ?? '').toLowerCase();
  if (!r) return 'OTHER';
  if (r.includes('declin')) return 'DRIVER_DECLINED';
  if (r.includes('cancel')) return 'CUSTOMER_CANCELLED';
  if (r.includes('closed before payment') || r.includes('not completed in time')) {
    return 'PAYMENT_CLOSED_BOOKING';
  }
  return 'OTHER';
}

export function mapPaymentRefundToDto(row: {
  id: string;
  amountPaise: number;
  reason: string | null;
  status: RefundStatus;
  createdAt: Date;
  processedAt: Date | null;
  bookingId: string;
  bookingRef: string;
}): RefundTrackingDto {
  const status = mapRefundStatus(row.status);
  return {
    id: row.id,
    source: 'PAYMENT_REFUND',
    bookingId: row.bookingId,
    bookingRef: row.bookingRef,
    amountPaise: row.amountPaise,
    status,
    reasonCode: mapRefundReasonCode(row.reason),
    initiatedAt: row.createdAt.toISOString(),
    processedAt: row.processedAt ? row.processedAt.toISOString() : null,
    destination: 'ORIGINAL_PAYMENT_METHOD',
  };
}

/** Returns null when the prepayment is not (or no longer) a refund. */
export function mapPrepaymentToRefundDto(row: {
  id: string;
  amountPaise: number;
  status: BookingPrepaymentStatus;
  refundReason: string | null;
  refundedAt: Date | null;
  updatedAt: Date;
  bookingId: string;
  bookingRef: string;
}): RefundTrackingDto | null {
  const status = mapPrepaymentRefundStatus(row.status);
  if (!status) return null;
  // No dedicated "refund requested" column exists: the row is updated when the refund is claimed, so
  // updatedAt is the best available initiation time until the refund completes (refundedAt).
  const initiated = row.refundedAt ?? row.updatedAt;
  return {
    id: `prepay:${row.id}`,
    source: 'BOOKING_PREPAYMENT',
    bookingId: row.bookingId,
    bookingRef: row.bookingRef,
    amountPaise: row.amountPaise,
    status,
    reasonCode: mapRefundReasonCode(row.refundReason),
    initiatedAt: initiated.toISOString(),
    processedAt: status === 'REFUNDED' && row.refundedAt ? row.refundedAt.toISOString() : null,
    destination: 'ORIGINAL_PAYMENT_METHOD',
  };
}

export function sortRefundsNewestFirst(refunds: RefundTrackingDto[]): RefundTrackingDto[] {
  return [...refunds].sort((a, b) => {
    const diff = Date.parse(b.initiatedAt) - Date.parse(a.initiatedAt);
    return diff !== 0 ? diff : a.id.localeCompare(b.id);
  });
}

export function summarizeRefunds(refunds: RefundTrackingDto[]): RefundTrackingSummary {
  let totalRefundedPaise = 0;
  let pendingPaise = 0;
  let failedPaise = 0;
  for (const r of refunds) {
    if (r.status === 'REFUNDED') totalRefundedPaise += r.amountPaise;
    else if (r.status === 'INITIATED') pendingPaise += r.amountPaise;
    else failedPaise += r.amountPaise;
  }
  return { totalRefundedPaise, pendingPaise, failedPaise, count: refunds.length };
}

/** Step index (0 Requested, 1 Processing, 2 Refunded) used by the tracker UI; -1 when failed. */
export function refundStepIndex(status: RefundTrackingStatus): number {
  if (status === 'REFUNDED') return 2;
  if (status === 'INITIATED') return 1;
  return -1;
}
