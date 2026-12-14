import type { OtpPurpose } from '@/generated/prisma/client';
import { getEnv } from '@/shared/env';
import { Msg91OtpProvider } from './msg91-otp-provider';

export interface OtpDispatchPayload {
  normalizedMobile: string;
  code: string;
  purpose: OtpPurpose;
  locale: string;
}

export interface OtpProvider {
  readonly name: string;
  sendOtp(payload: OtpDispatchPayload): Promise<void>;
}

/**
 * Safe development/test adapter.
 * Stores dispatched OTPs in memory for automated tests without console logging.
 */
export class TestOtpProvider implements OtpProvider {
  public readonly name = 'test';
  private readonly sentMap = new Map<string, OtpDispatchPayload>();

  async sendOtp(payload: OtpDispatchPayload): Promise<void> {
    this.sentMap.set(`${payload.normalizedMobile}:${payload.purpose}`, payload);
  }

  public getLastOtp(normalizedMobile: string, purpose: OtpPurpose): string | undefined {
    return this.sentMap.get(`${normalizedMobile}:${purpose}`)?.code;
  }

  public clear(): void {
    this.sentMap.clear();
  }
}

export const testOtpProvider = new TestOtpProvider();

let cachedProvider: OtpProvider | null = null;

export function getOtpProvider(): OtpProvider {
  const env = getEnv();
  if (env.OTP_PROVIDER === 'test') return testOtpProvider;
  if (!cachedProvider) {
    cachedProvider = new Msg91OtpProvider({
      authKey: env.MSG91_AUTH_KEY ?? '',
      templateId: env.MSG91_OTP_TEMPLATE_ID ?? '',
      otpVariable: env.MSG91_OTP_VARIABLE,
    });
  }
  return cachedProvider;
}
