import { scrubPii } from './mask';

/**
 * Failure of an SMS / email provider call. The message carries the provider name and HTTP status (for
 * diagnosis) and a provider message with phone numbers / e-mail addresses removed. It never contains the
 * OTP, the recipient or any credential.
 */
export class DeliveryError extends Error {
  constructor(
    public readonly provider: string,
    public readonly status: number | null,
    detail?: string
  ) {
    const safeDetail = detail ? scrubPii(String(detail)).slice(0, 120) : '';
    super(
      `${provider} delivery failed (${status === null ? 'no response' : `HTTP ${status}`}${safeDetail ? `: ${safeDetail}` : ''})`
    );
    this.name = 'DeliveryError';
  }
}
