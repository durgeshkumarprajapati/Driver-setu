import { getEnv } from '@/shared/env';
import { BrevoEmailProvider, ResendEmailProvider } from './http-email-providers';

export interface EmailMessage {
  to: string;
  subject: string;
  template: 'EMAIL_VERIFICATION' | 'PASSWORD_RESET';
  token: string;
  locale: string;
}

export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<void>;
}

/**
 * Safe development/test email adapter.
 * Captures tokens in memory for automated tests without logging secrets.
 */
export class TestEmailProvider implements EmailProvider {
  public readonly name = 'test';
  private readonly sent = new Map<string, EmailMessage>();

  async send(message: EmailMessage): Promise<void> {
    this.sent.set(`${message.to}:${message.template}`, message);
  }

  public getLastToken(email: string, template: EmailMessage['template']): string | undefined {
    return this.sent.get(`${email.toLowerCase()}:${template}`)?.token;
  }

  public clear(): void {
    this.sent.clear();
  }
}

export const testEmailProvider = new TestEmailProvider();

let cachedProvider: EmailProvider | null = null;

export function getEmailProvider(): EmailProvider {
  const env = getEnv();
  if (env.EMAIL_PROVIDER === 'test') return testEmailProvider;
  if (cachedProvider && cachedProvider.name === env.EMAIL_PROVIDER) return cachedProvider;

  const common = {
    fromAddress: env.EMAIL_FROM_ADDRESS ?? '',
    fromName: env.EMAIL_FROM_NAME,
    appUrl: env.NEXT_PUBLIC_APP_URL,
  };
  cachedProvider =
    env.EMAIL_PROVIDER === 'brevo'
      ? new BrevoEmailProvider({ ...common, apiKey: env.BREVO_API_KEY ?? '' })
      : new ResendEmailProvider({ ...common, apiKey: env.RESEND_API_KEY ?? '' });
  return cachedProvider;
}
