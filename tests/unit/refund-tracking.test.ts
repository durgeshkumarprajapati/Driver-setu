import { describe, expect, it } from 'vitest';
import {
  mapPaymentRefundToDto,
  mapPrepaymentRefundStatus,
  mapPrepaymentToRefundDto,
  mapRefundReasonCode,
  mapRefundStatus,
  refundStepIndex,
  sortRefundsNewestFirst,
  summarizeRefunds,
  type RefundTrackingDto,
} from '@/modules/payment/domain/refund-tracking';

const T1 = new Date('2026-12-01T10:00:00Z');
const T2 = new Date('2026-12-02T10:00:00Z');

describe('refund tracking: status mapping', () => {
  it('maps every RefundStatus', () => {
    expect(mapRefundStatus('PENDING')).toBe('INITIATED');
    expect(mapRefundStatus('PROCESSED')).toBe('REFUNDED');
    expect(mapRefundStatus('FAILED')).toBe('FAILED');
  });

  it('maps every BookingPrepaymentStatus (only refund states are refunds)', () => {
    expect(mapPrepaymentRefundStatus('CREATED')).toBeNull();
    expect(mapPrepaymentRefundStatus('CAPTURED')).toBeNull();
    expect(mapPrepaymentRefundStatus('EXPIRED')).toBeNull();
    expect(mapPrepaymentRefundStatus('REFUND_PENDING')).toBe('INITIATED');
    expect(mapPrepaymentRefundStatus('REFUNDED')).toBe('REFUNDED');
  });

  it('step index drives the tracker', () => {
    expect(refundStepIndex('INITIATED')).toBe(1);
    expect(refundStepIndex('REFUNDED')).toBe(2);
    expect(refundStepIndex('FAILED')).toBe(-1);
  });
});

describe('refund tracking: reason codes', () => {
  it('maps the free-text reasons the app writes', () => {
    expect(mapRefundReasonCode('Driver declined the booking')).toBe('DRIVER_DECLINED');
    expect(mapRefundReasonCode('Cancelled by customer')).toBe('CUSTOMER_CANCELLED');
    expect(mapRefundReasonCode('Booking closed before payment was received')).toBe(
      'PAYMENT_CLOSED_BOOKING'
    );
    expect(mapRefundReasonCode('Payment was not completed in time')).toBe('PAYMENT_CLOSED_BOOKING');
    expect(mapRefundReasonCode('Goodwill gesture')).toBe('OTHER');
    expect(mapRefundReasonCode(null)).toBe('OTHER');
    expect(mapRefundReasonCode('')).toBe('OTHER');
  });
});

describe('refund tracking: DTO mapping', () => {
  const booking = { bookingId: 'b1', bookingRef: 'DS-100001' };

  it.each([
    ['PENDING', 'INITIATED', null],
    ['PROCESSED', 'REFUNDED', T2],
    ['FAILED', 'FAILED', null],
  ] as const)('Refund row %s -> %s', (status, expected, processedAt) => {
    const dto = mapPaymentRefundToDto({
      id: 'r1',
      amountPaise: 50_000,
      reason: 'Cancelled by customer',
      status,
      createdAt: T1,
      processedAt,
      ...booking,
    });
    expect(dto).toMatchObject({
      id: 'r1',
      source: 'PAYMENT_REFUND',
      status: expected,
      amountPaise: 50_000,
      reasonCode: 'CUSTOMER_CANCELLED',
      initiatedAt: T1.toISOString(),
      processedAt: processedAt ? processedAt.toISOString() : null,
      destination: 'ORIGINAL_PAYMENT_METHOD',
      bookingRef: 'DS-100001',
    });
  });

  it('prepayment REFUND_PENDING -> INITIATED using updatedAt, no processedAt', () => {
    const dto = mapPrepaymentToRefundDto({
      id: 'p1',
      amountPaise: 90_000,
      status: 'REFUND_PENDING',
      refundReason: 'Driver declined the booking',
      refundedAt: null,
      updatedAt: T1,
      ...booking,
    })!;
    expect(dto).toMatchObject({
      id: 'prepay:p1',
      source: 'BOOKING_PREPAYMENT',
      status: 'INITIATED',
      reasonCode: 'DRIVER_DECLINED',
      initiatedAt: T1.toISOString(),
      processedAt: null,
    });
  });

  it('prepayment REFUNDED -> REFUNDED with processedAt = refundedAt', () => {
    const dto = mapPrepaymentToRefundDto({
      id: 'p2',
      amountPaise: 90_000,
      status: 'REFUNDED',
      refundReason: null,
      refundedAt: T2,
      updatedAt: T2,
      ...booking,
    })!;
    expect(dto.status).toBe('REFUNDED');
    expect(dto.processedAt).toBe(T2.toISOString());
    expect(dto.reasonCode).toBe('OTHER');
  });

  it.each(['CREATED', 'CAPTURED', 'EXPIRED'] as const)(
    'prepayment %s is not a refund',
    (status) => {
      expect(
        mapPrepaymentToRefundDto({
          id: 'p3',
          amountPaise: 1,
          status,
          refundReason: null,
          refundedAt: null,
          updatedAt: T1,
          ...booking,
        })
      ).toBeNull();
    }
  );
});

describe('refund tracking: summary + sorting', () => {
  const mk = (
    id: string,
    status: RefundTrackingDto['status'],
    amountPaise: number,
    at: Date
  ): RefundTrackingDto => ({
    id,
    source: 'PAYMENT_REFUND',
    bookingId: 'b',
    bookingRef: 'DS-1',
    amountPaise,
    status,
    reasonCode: 'OTHER',
    initiatedAt: at.toISOString(),
    processedAt: null,
    destination: 'ORIGINAL_PAYMENT_METHOD',
  });

  it('totals refunded / pending / failed separately', () => {
    const list = [
      mk('a', 'REFUNDED', 1000, T1),
      mk('b', 'REFUNDED', 500, T1),
      mk('c', 'INITIATED', 300, T2),
      mk('d', 'FAILED', 200, T2),
    ];
    expect(summarizeRefunds(list)).toEqual({
      totalRefundedPaise: 1500,
      pendingPaise: 300,
      failedPaise: 200,
      count: 4,
    });
    expect(summarizeRefunds([])).toEqual({
      totalRefundedPaise: 0,
      pendingPaise: 0,
      failedPaise: 0,
      count: 0,
    });
  });

  it('sorts newest first without mutating the input', () => {
    const list = [mk('old', 'REFUNDED', 1, T1), mk('new', 'REFUNDED', 1, T2)];
    expect(sortRefundsNewestFirst(list).map((r) => r.id)).toEqual(['new', 'old']);
    expect(list[0]?.id).toBe('old');
  });
});
