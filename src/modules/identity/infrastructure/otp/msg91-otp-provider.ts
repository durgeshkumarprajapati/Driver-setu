import { normalizeIndianMobile } from '@/modules/identity/domain/identifiers';
import { DeliveryError } from '@/shared/ops/delivery-error';
import { fetchWithRetry } from '@/shared/http/fetch-with-retry';
import type { OtpDispatchPayload, OtpProvider } from './otp-provider';

export interface Msg91Config {
  authKey: string;
  /** DLT-approved template registered in MSG91 (the template body contains ##OTP##). */
  templateId: string;
  /** Name of the variable in the template that receives the code. Default: OTP. */
  otpVariable: string;
  endpoint?: string;
}

/**
 * MSG91 Flow API adapter (India, DLT-compliant).
 * Docs: https://docs.msg91.com/  (POST /api/v5/flow). The sender ID and the exact message text are
 * fixed by the DLT-approved template; we only supply the recipient and the OTP variable.
 */
export class Msg91OtpProvider implements OtpProvider {
  public readonly name = 'msg91';

  constructor(private readonly config: Msg91Config) {}

  async sendOtp(payload: OtpDispatchPayload): Promise<void> {
    // MSG91 expects the number with country code and without '+', e.g. 919876543210. Normalise here too so a
    // caller passing "98765 43210" or "+91 98765 43210" still works; invalid numbers fail before any request.
    const mobiles = normalizeIndianMobile(payload.normalizedMobile).replace(/^\+/, '');
    let res: Response;
    try {
      res = await fetchWithRetry(this.config.endpoint ?? 'https://control.msg91.com/api/v5/flow', {
        method: 'POST',
        headers: {
          authkey: this.config.authKey,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          template_id: this.config.templateId,
          short_url: '0',
          recipients: [{ mobiles, [this.config.otpVariable]: payload.code }],
        }),
      });
    } catch {
      throw new DeliveryError('MSG91', null, 'network error or timeout');
    }

    const body = (await res.json().catch(() => null)) as { type?: string; message?: string } | null;
    // MSG91 answers HTTP 200 with {"type":"error"} for rejected requests (bad template, DLT, auth, balance):
    // anything other than an explicit success is a failure.
    if (!res.ok || body?.type !== 'success') {
      throw new DeliveryError('MSG91', res.status, body?.message);
    }
  }
}
