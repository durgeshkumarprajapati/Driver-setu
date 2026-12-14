import 'dotenv/config';
import { getEmailProvider } from '../src/modules/identity/infrastructure/email/email-provider';
import { getOtpProvider } from '../src/modules/identity/infrastructure/otp/otp-provider';
import { getEnv } from '../src/shared/env';
import { maskEmail, maskPhone } from '../src/shared/ops/mask';
import { DeliveryError } from '../src/shared/ops/delivery-error';

/** Print the provider's HTTP status (when known) so the owner can tell auth / DLT / balance problems apart. */
function describeFailure(e: unknown): string {
  if (e instanceof DeliveryError) {
    return `${e.message} [provider=${e.provider} status=${e.status ?? 'none'}]`;
  }
  return e instanceof Error ? e.message : String(e);
}

/**
 * Sends ONE real test SMS and/or ONE real test email using the providers configured in .env.
 *   npx tsx scripts/check-delivery.ts --sms +919876543210
 *   npx tsx scripts/check-delivery.ts --email you@example.com
 *   npx tsx scripts/check-delivery.ts --sms +919876543210 --email you@example.com
 * The SMS carries a random 6-digit code (not a real login code). Costs one SMS credit.
 */
function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const env = getEnv();
  const sms = arg('sms');
  const email = arg('email');
  if (!sms && !email) {
    console.error(
      'Usage: tsx scripts/check-delivery.ts [--sms +91XXXXXXXXXX] [--email you@example.com]'
    );
    process.exit(1);
  }
  let failed = false;

  if (sms) {
    console.info(`OTP_PROVIDER=${env.OTP_PROVIDER}`);
    if (env.OTP_PROVIDER === 'test') {
      console.error(
        'FAIL SMS: OTP_PROVIDER=test sends nothing. Set OTP_PROVIDER=msg91 and the MSG91_* values.'
      );
      failed = true;
    } else {
      try {
        const code = String(Math.floor(100000 + Math.random() * 900000));
        await getOtpProvider().sendOtp({
          normalizedMobile: sms,
          code,
          purpose: 'LOGIN',
          locale: 'en',
        });
        console.info(
          `PASS SMS: provider ${env.OTP_PROVIDER} accepted the request (HTTP 200, type=success) for ${maskPhone(sms)}. Check the phone (code ${code}).`
        );
      } catch (e) {
        console.error('FAIL SMS:', describeFailure(e));
        failed = true;
      }
    }
  }

  if (email) {
    console.info(`EMAIL_PROVIDER=${env.EMAIL_PROVIDER}`);
    if (env.EMAIL_PROVIDER === 'test') {
      console.error(
        'FAIL EMAIL: EMAIL_PROVIDER=test sends nothing. Set EMAIL_PROVIDER=brevo|resend and its keys.'
      );
      failed = true;
    } else {
      try {
        await getEmailProvider().send({
          to: email,
          subject: 'DriverSetu delivery test',
          template: 'EMAIL_VERIFICATION',
          token: 'delivery-test-token',
          locale: 'en',
        });
        console.info(
          `PASS EMAIL: provider ${env.EMAIL_PROVIDER} accepted the request (HTTP 2xx) for ${maskEmail(email)}. Check the inbox (and spam).`
        );
      } catch (e) {
        console.error('FAIL EMAIL:', describeFailure(e));
        failed = true;
      }
    }
  }
  process.exit(failed ? 1 : 0);
}

void main();
