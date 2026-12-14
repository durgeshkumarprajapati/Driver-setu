import 'dotenv/config';
import { getPaymentProvider } from '../src/modules/payment/infrastructure/providers/payment-provider';
import { getEnv } from '../src/shared/env';

/**
 * Live-payment smoke test: one real Rs.1 payment, then a refund. It is NOT run by CI and costs real money
 * (Rs.1; Razorpay normally keeps its fee on the refunded payment).
 *
 *   npm run smoke:live-payment -- create            # makes a Rs.1 Razorpay Payment Link; open the URL and pay Rs.1
 *   npm run smoke:live-payment -- status plink_XXX  # shows the payment id once paid
 *   npm run smoke:live-payment -- refund pay_XXX    # refunds the Rs.1 (verifies the refund API with live keys)
 *
 * Afterwards check Razorpay Dashboard > Settings > Webhooks > your webhook > Logs: payment.captured,
 * refund.created and refund.processed should show "200". Your app logs show them as ignored events
 * (razorpay_webhook_unknown_order / refund_unknown_payment) because this payment is not a booking.
 * Refuses to run unless RAZORPAY_MODE=live with a rzp_live_ key.
 */
const [, , command, arg] = process.argv;

function authHeader(keyId: string, secret: string): string {
  return `Basic ${Buffer.from(`${keyId}:${secret}`).toString('base64')}`;
}

async function main() {
  const env = getEnv();
  if (
    env.PAYMENT_PROVIDER !== 'razorpay' ||
    env.RAZORPAY_MODE !== 'live' ||
    !env.RAZORPAY_KEY_ID?.startsWith('rzp_live_') ||
    !env.RAZORPAY_KEY_SECRET
  ) {
    console.error(
      'REFUSED: needs PAYMENT_PROVIDER=razorpay, RAZORPAY_MODE=live and a rzp_live_ key. For test mode use: npm run check:razorpay'
    );
    process.exit(1);
  }
  const auth = authHeader(env.RAZORPAY_KEY_ID, env.RAZORPAY_KEY_SECRET);

  if (command === 'create') {
    const res = await fetch('https://api.razorpay.com/v1/payment_links', {
      method: 'POST',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: 100,
        currency: 'INR',
        description: 'DriverSetu live smoke test (Rs.1, will be refunded)',
        reference_id: `smoke_${Date.now()}`,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => null)) as {
      id?: string;
      short_url?: string;
      error?: { description?: string };
    } | null;
    console.info(`Razorpay answered HTTP ${res.status}`);
    if (!res.ok || !body?.short_url) {
      console.error('FAIL:', body?.error?.description ?? 'no payment link returned');
      process.exit(1);
    }
    console.info(`Payment link id: ${body.id}`);
    console.info(`Open this URL and pay Rs.1: ${body.short_url}`);
    console.info(`Then run: npm run smoke:live-payment -- status ${body.id}`);
    return;
  }

  if (command === 'status' && arg) {
    const res = await fetch(
      `https://api.razorpay.com/v1/payment_links/${encodeURIComponent(arg)}`,
      {
        headers: { Authorization: auth },
        signal: AbortSignal.timeout(15_000),
      }
    );
    const body = (await res.json().catch(() => null)) as {
      status?: string;
      payments?: { payment_id: string; status: string; amount: number }[] | null;
    } | null;
    console.info(`Razorpay answered HTTP ${res.status}; link status: ${body?.status ?? 'unknown'}`);
    for (const p of body?.payments ?? []) {
      console.info(`payment ${p.payment_id}: ${p.status}, ${p.amount} paise`);
    }
    if (!body?.payments?.length) console.info('No payment yet.');
    return;
  }

  if (command === 'refund' && arg?.startsWith('pay_')) {
    const r = await getPaymentProvider().createRefund({
      providerPaymentId: arg,
      amountPaise: 100,
      reason: 'live smoke test',
      receipt: `smoke_refund_${arg.slice(-12)}`,
    });
    console.info(
      `PASS: refund ${r.providerRefundId} is ${r.status}${r.alreadyRefunded ? ' (it was already refunded)' : ''}. Money returns to the payer in about 5-7 working days.`
    );
    return;
  }

  console.error('Usage: smoke-live-payment create | status <plink_id> | refund <pay_id>');
  process.exit(1);
}

main().catch((err) => {
  console.error('FAIL:', err instanceof Error ? err.message : err);
  process.exit(1);
});
