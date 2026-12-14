import {
  mapPaymentRefundToDto,
  mapPrepaymentToRefundDto,
  sortRefundsNewestFirst,
  type RefundTrackingDto,
} from '@/modules/payment/domain/refund-tracking';
import { prisma } from '@/shared/database/prisma';

/**
 * All refunds of one customer: provider refunds of captured trip payments (Refund rows) plus refunds
 * of booking prepayments. Scoped to the customer in the query; optionally to one booking.
 */
export async function listCustomerRefunds(
  customerUserId: string,
  options: { bookingId?: string } = {}
): Promise<RefundTrackingDto[]> {
  const { bookingId } = options;
  const [refundRows, prepayRows] = await Promise.all([
    prisma.refund.findMany({
      where: {
        payment: {
          customerUserId,
          booking: { customerUserId, ...(bookingId ? { id: bookingId } : {}) },
        },
      },
      include: { payment: { select: { booking: { select: { id: true, bookingRef: true } } } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.bookingPrepayment.findMany({
      where: {
        customerUserId,
        status: { in: ['REFUND_PENDING', 'REFUNDED'] },
        ...(bookingId ? { bookingId } : {}),
      },
      include: { booking: { select: { id: true, bookingRef: true } } },
      orderBy: { updatedAt: 'desc' },
    }),
  ]);

  const dtos: RefundTrackingDto[] = [];
  for (const r of refundRows) {
    dtos.push(
      mapPaymentRefundToDto({
        id: r.id,
        amountPaise: r.amountPaise,
        reason: r.reason,
        status: r.status,
        createdAt: r.createdAt,
        processedAt: r.processedAt,
        bookingId: r.payment.booking.id,
        bookingRef: r.payment.booking.bookingRef,
      })
    );
  }
  for (const p of prepayRows) {
    const dto = mapPrepaymentToRefundDto({
      id: p.id,
      amountPaise: p.amountPaise,
      status: p.status,
      refundReason: p.refundReason,
      refundedAt: p.refundedAt,
      updatedAt: p.updatedAt,
      bookingId: p.booking.id,
      bookingRef: p.booking.bookingRef,
    });
    if (dto) dtos.push(dto);
  }
  return sortRefundsNewestFirst(dtos);
}
