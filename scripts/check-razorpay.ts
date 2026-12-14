import 'dotenv/config';
import { getPaymentProvider } from '../src/modules/payment/infrastructure/providers/payment-provider';
import { getEnv } from '../src/shared/env';

/**
 * Verifies your Razorpay TEST credentials against the real API by creating a Rs.1 order
 * (an order is not a charge; nothing is debited). Refuses to run with live keys.
 *   npx tsx scripts/check-razorpay.ts
 */
async function main() {
  const env = getEnv();
  const mask = (v?: string) => (v ? `${v.slice(0, 12)}...` : '(not set)');
  console.info('PAYMENT_PROVIDER (effective):', env.PAYMENT_PROVIDER);
  console.info('RAZORPAY_MODE:', env.RAZORPAY_MODE);
  console.info('RAZORPAY_KEY_ID:', mask(env.RAZORPAY_KEY_ID));
  console.info('RAZORPAY_KEY_SECRET set:', Boolean(env.RAZORPAY_KEY_SECRET));
  console.info('RAZORPAY_WEBHOOK_SECRET set:', Boolean(env.RAZORPAY_WEBHOOK_SECRET));

  if (env.PAYMENT_PROVIDER !== 'razorpay') {
    console.error(
      'FAIL: Razorpay is not the active provider. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in .env (and unset PAYMENT_PROVIDER or set it to razorpay).'
    );
    process.exit(1);
  }
  if (env.RAZORPAY_MODE !== 'test') {
    console.error('REFUSED: this check only runs in test mode (RAZORPAY_MODE=test).');
    process.exit(1);
  }

  const order = await getPaymentProvider().createOrder({
    amountPaise: 100,
    currency: 'INR',
    receipt: `check_${Date.now()}`,
  });
  console.info(
    `OK: Razorpay accepted your test credentials. Created test order ${order.providerOrderId} (Rs.1, not charged).`
  );
  if (!env.RAZORPAY_WEBHOOK_SECRET) {
    console.info(
      'NOTE: RAZORPAY_WEBHOOK_SECRET is not set. Checkout still works (payments are verified on return); webhooks are rejected until it is set.'
    );
  }
}

main().catch((err) => {
  console.error('FAIL:', err instanceof Error ? err.message : err);
  process.exit(1);
});
