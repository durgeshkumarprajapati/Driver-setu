import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';
import type { TripOtpPurpose } from '@/generated/prisma/client';

export function generateFourDigitTripOtp(): string {
  return randomInt(1000, 10_000).toString();
}

export function hashTripOtp(
  code: string,
  tripId: string,
  purpose: TripOtpPurpose,
  secret: string
): string {
  return createHmac('sha256', secret).update(`${tripId}:${purpose}:${code}`).digest('hex');
}

export function constantTimeEqualHex(aHex: string, bHex: string): boolean {
  const aBuf = Buffer.from(aHex, 'hex');
  const bBuf = Buffer.from(bHex, 'hex');
  if (aBuf.length !== bBuf.length) return false;
  return timingSafeEqual(aBuf, bBuf);
}

function deriveAesKey(secret: string): Buffer {
  return createHash('sha256').update(`${secret}:trip-otp-aes-256`).digest();
}

export function encryptTripOtpForCustomer(code: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveAesKey(secret), iv);
  const encrypted = Buffer.concat([cipher.update(code, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptTripOtpForCustomer(payload: string, secret: string): string | null {
  const parts = payload.split(':');
  if (parts.length !== 3) return null;
  const [ivHex, tagHex, dataHex] = parts;
  if (!ivHex || !tagHex || !dataHex) return null;
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      deriveAesKey(secret),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}
