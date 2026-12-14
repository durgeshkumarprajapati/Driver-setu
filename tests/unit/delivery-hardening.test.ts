import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BrevoEmailProvider,
  ResendEmailProvider,
} from '@/modules/identity/infrastructure/email/http-email-providers';
import { Msg91OtpProvider } from '@/modules/identity/infrastructure/otp/msg91-otp-provider';
import { DeliveryError } from '@/shared/ops/delivery-error';

afterEach(() => vi.unstubAllGlobals());

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn(
    async (_url: string, _init?: RequestInit) =>
      new Response(typeof body === 'string' ? body : JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      })
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}

const sms = new Msg91OtpProvider({ authKey: 'AUTHKEY', templateId: 'tmpl-9', otpVariable: 'OTP' });
const otp = (mobile = '+919902060001', code = '482913') => ({
  normalizedMobile: mobile,
  code,
  purpose: 'LOGIN' as const,
  locale: 'en',
});

describe('MSG91 request shape and error handling', () => {
  it('sends authkey header, template_id and mobile with country code 91 (no +)', async () => {
    const fetchMock = mockFetch(200, { type: 'success', message: 'reqid' });
    await sms.sendOtp(otp());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://control.msg91.com/api/v5/flow');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['authkey']).toBe('AUTHKEY');
    expect(JSON.parse(init.body as string)).toEqual({
      template_id: 'tmpl-9',
      short_url: '0',
      recipients: [{ mobiles: '919902060001', OTP: '482913' }],
    });
  });

  it('uses the configured variable name', async () => {
    const fetchMock = mockFetch(200, { type: 'success' });
    await new Msg91OtpProvider({ authKey: 'k', templateId: 't', otpVariable: 'var1' }).sendOtp(
      otp()
    );
    const body = JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string);
    expect(body.recipients[0]).toEqual({ mobiles: '919902060001', var1: '482913' });
  });

  it.each([
    ['+91 99020 60001'],
    ['9902060001'],
    ['919902060001'],
    ['09902060001'],
    ['+91-9902060001'],
  ])('normalises Indian number %s', async (raw) => {
    const fetchMock = mockFetch(200, { type: 'success' });
    await sms.sendOtp(otp(raw));
    const body = JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string);
    expect(body.recipients[0].mobiles).toBe('919902060001');
  });

  it('rejects an invalid number without calling MSG91', async () => {
    const fetchMock = mockFetch(200, { type: 'success' });
    await expect(sms.sendOtp(otp('12345'))).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('treats HTTP 200 with type "error" as a FAILURE', async () => {
    mockFetch(200, { type: 'error', message: 'Template ID is not valid' });
    const err = (await sms.sendOtp(otp()).catch((e) => e)) as DeliveryError;
    expect(err).toBeInstanceOf(DeliveryError);
    expect(err.provider).toBe('MSG91');
    expect(err.status).toBe(200);
    expect(err.message).toContain('Template ID is not valid');
  });

  it('treats a 200 with a non-JSON or typeless body as a failure', async () => {
    mockFetch(200, '<html>gateway</html>');
    await expect(sms.sendOtp(otp())).rejects.toBeInstanceOf(DeliveryError);
    mockFetch(200, { message: 'no type' });
    await expect(sms.sendOtp(otp())).rejects.toBeInstanceOf(DeliveryError);
  });

  it('treats HTTP 401/400 as failure with the status in the message', async () => {
    mockFetch(401, { type: 'error', message: 'Authentication failure' });
    await expect(sms.sendOtp(otp())).rejects.toThrow(/MSG91 delivery failed \(HTTP 401/);
  });

  it('never leaks the OTP, the full number or the auth key in errors, even if MSG91 echoes them', async () => {
    mockFetch(200, { type: 'error', message: 'Invalid number 919902060001 code 482913' });
    const err = (await sms.sendOtp(otp()).catch((e) => e)) as Error;
    expect(err.message).not.toContain('919902060001');
    expect(err.message).not.toContain('9902060001');
    expect(err.message).not.toContain('AUTHKEY');
  });

  it('maps network errors to a DeliveryError with no status', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    const err = (await sms.sendOtp(otp()).catch((e) => e)) as DeliveryError;
    expect(err).toBeInstanceOf(DeliveryError);
    expect(err.status).toBeNull();
    expect(err.message).not.toContain('482913');
  });
});

describe('email providers', () => {
  const message = {
    to: 'jane.doe@example.com',
    subject: 's',
    template: 'EMAIL_VERIFICATION' as const,
    token: 'tok123',
    locale: 'en',
  };
  const common = {
    apiKey: 'APIKEY',
    fromAddress: 'no-reply@driversetu.in',
    fromName: 'DriverSetu',
    appUrl: 'https://app.driversetu.in',
  };

  it('Brevo: URL, api-key header, sender/to, subject, HTML and text parts', async () => {
    const fetchMock = mockFetch(201, { messageId: 'm1' });
    await new BrevoEmailProvider(common).send(message);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['api-key']).toBe('APIKEY');
    const body = JSON.parse(init.body as string);
    expect(body.sender).toEqual({ name: 'DriverSetu', email: 'no-reply@driversetu.in' });
    expect(body.to).toEqual([{ email: 'jane.doe@example.com' }]);
    expect(body.subject).toBeTruthy();
    expect(body.htmlContent).toContain('<');
    expect(body.textContent).toContain('verify-email?token=tok123');
  });

  it('Resend: URL, Bearer auth, from with name, HTML and text parts', async () => {
    const fetchMock = mockFetch(200, { id: 'r1' });
    await new ResendEmailProvider(common).send(message);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect((init.headers as Record<string, string>)['authorization']).toBe('Bearer APIKEY');
    const body = JSON.parse(init.body as string);
    expect(body.from).toBe('DriverSetu <no-reply@driversetu.in>');
    expect(body.to).toEqual(['jane.doe@example.com']);
    expect(body.html).toContain('<');
    expect(body.text).toContain('verify-email?token=tok123');
  });

  it('Resend strips header-injection characters from the sender name', async () => {
    const fetchMock = mockFetch(200, { id: 'r1' });
    await new ResendEmailProvider({ ...common, fromName: 'Evil <x@y.z>\r\nBcc: a@b.c' }).send(
      message
    );
    const body = JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string);
    expect(body.from).not.toMatch(/[\r\n]/);
    expect(body.from.match(/</g)).toHaveLength(1);
  });

  it('validates the from address and recipient before any request', async () => {
    const fetchMock = mockFetch(200, {});
    await expect(
      new BrevoEmailProvider({ ...common, fromAddress: 'nope' }).send(message)
    ).rejects.toBeInstanceOf(DeliveryError);
    await expect(
      new ResendEmailProvider(common).send({ ...message, to: 'not an email' })
    ).rejects.toBeInstanceOf(DeliveryError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps provider errors to provider + status without the recipient or the key', async () => {
    mockFetch(422, { message: 'Invalid recipient jane.doe@example.com' });
    for (const p of [new BrevoEmailProvider(common), new ResendEmailProvider(common)]) {
      const err = (await p.send(message).catch((e) => e)) as DeliveryError;
      expect(err).toBeInstanceOf(DeliveryError);
      expect(err.status).toBe(422);
      expect(err.message).toMatch(/(Brevo|Resend) delivery failed \(HTTP 422/);
      expect(err.message).not.toContain('jane.doe@example.com');
      expect(err.message).not.toContain('APIKEY');
    }
  });

  it('maps network errors to a DeliveryError without a status', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    const err = (await new BrevoEmailProvider(common)
      .send(message)
      .catch((e) => e)) as DeliveryError;
    expect(err.status).toBeNull();
    expect(err.provider).toBe('Brevo');
  });
});
