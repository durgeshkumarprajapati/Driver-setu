export {
  createPaymentForCompletedTripRepo as createPaymentForCompletedTrip,
  verifyCustomerPaymentRepo as verifyCustomerPayment,
  processPaymentWebhookRepo as processPaymentWebhook,
  initiateRefundRepo as initiateRefund,
  listCustomerPaymentsRepo as listCustomerPayments,
  getPaymentDetailForActorRepo as getPaymentDetailForActor,
  selectCashPaymentRepo as selectCashPayment,
  confirmCashReceivedRepo as confirmCashReceived,
  prepareOnlineCheckoutRepo as prepareOnlineCheckout,
  getTripPaymentForDriverRepo as getTripPaymentForDriver,
  listPendingCashForDriverRepo as listPendingCashForDriver,
  type PendingCashDto,
  type OnlineCheckoutDto,
} from '@/modules/payment/infrastructure/payment-repository';

import { getEnv } from '@/shared/env';

/** Whether online payment is really available (Razorpay configured) or only the built-in test provider is active. */
export function getPaymentClientConfig(): { onlineAvailable: boolean; mode: 'test' | 'live' } {
  const env = getEnv();
  return { onlineAvailable: env.PAYMENT_PROVIDER === 'razorpay', mode: env.RAZORPAY_MODE };
}

export {
  prepareBookingPrepaymentRepo as prepareBookingPrepayment,
  verifyBookingPrepaymentRepo as verifyBookingPrepayment,
  PREPAY_EXPIRY_MINUTES,
} from '@/modules/payment/infrastructure/prepayment-repository';
