import { fetchWithRetry } from '@/shared/http/fetch-with-retry';
import { DeliveryError } from '@/shared/ops/delivery-error';
import { renderEmail } from './email-templates';
import type { EmailMessage, EmailProvider } from './email-provider';

interface CommonConfig {
  apiKey: string;
  fromAddress: string;
  fromName: string;
  appUrl: string;
}

const EMAIL_RE = /^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/;

/** Fail fast on a malformed sender (misconfiguration) or recipient, before any request is made. */
function assertAddresses(from: string, to: string): void {
  if (!EMAIL_RE.test(from))
    throw new DeliveryError('email', null, 'EMAIL_FROM_ADDRESS is not a valid address');
  if (!EMAIL_RE.test(to)) throw new DeliveryError('email', null, 'recipient address is not valid');
}

async function call(provider: string, url: string, init: RequestInit): Promise<void> {
  let res: Response;
  try {
    res = await fetchWithRetry(url, init);
  } catch {
    throw new DeliveryError(provider, null, 'network error or timeout');
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new DeliveryError(provider, res.status, body?.message);
  }
}

/** Brevo (Sendinblue) transactional email — POST /v3/smtp/email, header `api-key`. */
export class BrevoEmailProvider implements EmailProvider {
  public readonly name = 'brevo';
  constructor(private readonly c: CommonConfig) {}

  async send(message: EmailMessage): Promise<void> {
    assertAddresses(this.c.fromAddress, message.to);
    const { subject, html, text } = renderEmail(message, this.c.appUrl);
    await call('Brevo', 'https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': this.c.apiKey,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { name: this.c.fromName, email: this.c.fromAddress },
        to: [{ email: message.to }],
        subject,
        htmlContent: html,
        textContent: text,
      }),
    });
  }
}

/** Resend transactional email — POST /emails, Bearer auth. */
export class ResendEmailProvider implements EmailProvider {
  public readonly name = 'resend';
  constructor(private readonly c: CommonConfig) {}

  async send(message: EmailMessage): Promise<void> {
    assertAddresses(this.c.fromAddress, message.to);
    const { subject, html, text } = renderEmail(message, this.c.appUrl);
    await call('Resend', 'https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.c.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        from: `${this.c.fromName.replace(/[<>"\r\n]/g, '')} <${this.c.fromAddress}>`,
        to: [message.to],
        subject,
        html,
        text,
      }),
    });
  }
}
