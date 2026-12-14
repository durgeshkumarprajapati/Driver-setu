import { afterEach, describe, expect, it, vi } from 'vitest';
import { Msg91OtpProvider } from '@/modules/identity/infrastructure/otp/msg91-otp-provider';
import {
  BrevoEmailProvider,
  ResendEmailProvider,
} from '@/modules/identity/infrastructure/email/http-email-providers';
import { renderEmail } from '@/modules/identity/infrastructure/email/email-templates';
import { getEnv } from '@/shared/env';

const BASE = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  SESSION_SECRET: 'unit-test-session-secret-0123456789abcdef',
};

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      })
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe('MSG91 OTP provider', () => {
  const provider = new Msg91OtpProvider({
    authKey: 'auth-key',
    templateId: 'tmpl-1',
    otpVariable: 'OTP',
  });

  it('sends the code to the number without the plus sign', async () => {
    const fetchMock = mockFetch(200, { type: 'success', message: 'ok' });
    await provider.sendOtp({
      normalizedMobile: '+919876543210',
      code: '123456',
      purpose: 'LOGIN',
      locale: 'en',
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://control.msg91.com/api/v5/flow');
    expect((init.headers as Record<string, string>).authkey).toBe('auth-key');
    expect(JSON.parse(init.body as string)).toEqual({
      template_id: 'tmpl-1',
      short_url: '0',
      recipients: [{ mobiles: '919876543210', OTP: '123456' }],
    });
  });

  it('throws without leaking the code when MSG91 rejects', async () => {
    mockFetch(200, { type: 'error', message: 'Template not approved' });
    const err = await provider
      .sendOtp({
        normalizedMobile: '+919876543210',
        code: '654321',
        purpose: 'LOGIN',
        locale: 'en',
      })
      .catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain('MSG91 delivery failed');
    expect((err as Error).message).not.toContain('654321');
    expect((err as Error).message).not.toContain('9876543210');
  });
});

describe('email providers', () => {
  const message = {
    to: 'a@example.com',
    subject: 'x',
    template: 'PASSWORD_RESET' as const,
    token: 'tok en/1',
    locale: 'en',
  };
  const common = {
    apiKey: 'key',
    fromAddress: 'no-reply@driversetu.in',
    fromName: 'DriverSetu',
    appUrl: 'https://app.example.com/',
  };

  it('renders a locale-aware link with the encoded token', () => {
    const { html, text, subject } = renderEmail(message, common.appUrl);
    expect(subject).toBe('Reset your DriverSetu password');
    expect(text).toContain('https://app.example.com/en/reset-password?token=tok%20en%2F1');
    expect(html).toContain('reset-password?token=tok%20en%2F1');
    const verify = renderEmail(
      { ...message, template: 'EMAIL_VERIFICATION', locale: 'hi' },
      common.appUrl
    );
    expect(verify.text).toContain('/hi/verify-email?token=');
  });

  it('Brevo sends sender/to/html with the api-key header', async () => {
    const fetchMock = mockFetch(201, { messageId: '1' });
    await new BrevoEmailProvider(common).send(message);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect((init.headers as Record<string, string>)['api-key']).toBe('key');
    const body = JSON.parse(init.body as string);
    expect(body.sender.email).toBe('no-reply@driversetu.in');
    expect(body.to).toEqual([{ email: 'a@example.com' }]);
    expect(body.htmlContent).toContain('reset-password');
  });

  it('Resend sends a bearer-authenticated request', async () => {
    const fetchMock = mockFetch(200, { id: 'x' });
    await new ResendEmailProvider(common).send(message);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer key');
    expect(JSON.parse(init.body as string).from).toBe('DriverSetu <no-reply@driversetu.in>');
  });

  it('reports provider HTTP errors', async () => {
    mockFetch(401, { message: 'Key not found' });
    await expect(new BrevoEmailProvider(common).send(message)).rejects.toThrow(
      /Brevo delivery failed \(HTTP 401/
    );
  });
});

describe('environment validation for SMS and email', () => {
  it('defaults to test providers', () => {
    const env = getEnv({ ...BASE });
    expect(env.OTP_PROVIDER).toBe('test');
    expect(env.EMAIL_PROVIDER).toBe('test');
  });

  it('requires MSG91 credentials when OTP_PROVIDER=msg91', () => {
    expect(() => getEnv({ ...BASE, OTP_PROVIDER: 'msg91' })).toThrow(/MSG91_AUTH_KEY/);
    expect(
      getEnv({
        ...BASE,
        OTP_PROVIDER: 'msg91',
        MSG91_AUTH_KEY: 'k',
        MSG91_OTP_TEMPLATE_ID: 't',
      }).OTP_PROVIDER
    ).toBe('msg91');
  });

  it('requires an API key and sender address for email providers', () => {
    expect(() => getEnv({ ...BASE, EMAIL_PROVIDER: 'brevo' })).toThrow(/BREVO_API_KEY/);
    expect(() => getEnv({ ...BASE, EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 'k' })).toThrow(
      /EMAIL_FROM_ADDRESS/
    );
    expect(
      getEnv({
        ...BASE,
        EMAIL_PROVIDER: 'resend',
        RESEND_API_KEY: 'k',
        EMAIL_FROM_ADDRESS: 'no-reply@driversetu.in',
      }).EMAIL_PROVIDER
    ).toBe('resend');
  });
});
