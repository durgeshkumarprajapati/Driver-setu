import {
  expireUnpaidPrepaidBookings,
  retryPendingPrepaymentRefunds,
} from '@/modules/payment/infrastructure/prepayment-repository';
import { expireUnansweredPaidRequests } from '@/modules/booking/infrastructure/unanswered-expiry-repository';
import type {
  BookingDetailDto,
  BookingHistoryFilters,
  BookingHistoryPage,
} from '@/modules/booking/domain/booking-history';
import {
  getCustomerBookingDetailRepo,
  listBookingHistoryRepo,
} from '@/modules/booking/infrastructure/booking-history-repository';
import {
  parseBookingHistoryQuery,
  pickBookingHistoryParams,
} from '@/modules/booking/validation/booking-history-schema';

export { parseBookingHistoryQuery, pickBookingHistoryParams };

export async function listCustomerBookingHistory(
  customerUserId: string,
  filters: BookingHistoryFilters
): Promise<BookingHistoryPage> {
  // Housekeeping that must never block the list (same as the plain bookings list)
  await expireUnpaidPrepaidBookings(new Date(), customerUserId).catch(() => 0);
  await expireUnansweredPaidRequests(new Date(), { customerUserId }).catch(() => 0);
  await retryPendingPrepaymentRefunds(customerUserId).catch(() => undefined);
  return listBookingHistoryRepo(customerUserId, filters);
}

async function loadHourlyBasePaise(): Promise<number | null> {
  try {
    const { getAdminPricingConfig } = await import('@/modules/administration');
    const pricing = await getAdminPricingConfig();
    return pricing.cityHourlyBasePaise;
  } catch {
    return null;
  }
}

/** NotFoundError when the booking does not exist or belongs to another customer. */
export async function getCustomerBookingDetail(
  customerUserId: string,
  bookingId: string,
  options: { hourlyBasePaise?: number | null } = {}
): Promise<BookingDetailDto> {
  const hourlyBasePaise =
    options.hourlyBasePaise !== undefined ? options.hourlyBasePaise : await loadHourlyBasePaise();
  return getCustomerBookingDetailRepo(customerUserId, bookingId, { hourlyBasePaise });
}
