import { describe, expect, it } from 'vitest';
import {
  constantTimeEqualHex,
  decryptTripOtpForCustomer,
  encryptTripOtpForCustomer,
  generateFourDigitTripOtp,
  hashTripOtp,
} from '@/modules/trip/domain/trip-otp';
import { assertValidTripTransition } from '@/modules/trip/domain/trip-transition';
import { verifyTripOtpSchema } from '@/modules/trip/validation/trip-schema';
import { ConflictError } from '@/shared/errors';

describe('trip domain & OTP unit rules', () => {
  it('enforces strict trip state machine without skipping or restarting', () => {
    expect(() =>
      assertValidTripTransition('ACCEPTED_PENDING_START', 'DRIVER_EN_ROUTE')
    ).not.toThrow();
    expect(() => assertValidTripTransition('DRIVER_EN_ROUTE', 'DRIVER_ARRIVED')).not.toThrow();
    expect(() => assertValidTripTransition('DRIVER_ARRIVED', 'TRIP_IN_PROGRESS')).not.toThrow();
    expect(() => assertValidTripTransition('TRIP_IN_PROGRESS', 'TRIP_COMPLETED')).not.toThrow();

    // Invalid / skipped transitions
    expect(() => assertValidTripTransition('ACCEPTED_PENDING_START', 'TRIP_IN_PROGRESS')).toThrow(
      ConflictError
    );
    expect(() => assertValidTripTransition('TRIP_COMPLETED', 'TRIP_IN_PROGRESS')).toThrow(
      ConflictError
    );
  });

  it('generates 4-digit OTPs, separates purposes/trips in hash, and encrypts for customer', () => {
    const code = generateFourDigitTripOtp();
    expect(code).toMatch(/^\d{4}$/);

    const secret = 'test-secret-key-32-chars-minimum-ok';
    const startHash = hashTripOtp(code, 'trip_1', 'START_TRIP', secret);
    const endHash = hashTripOtp(code, 'trip_1', 'END_TRIP', secret);
    const otherTripHash = hashTripOtp(code, 'trip_2', 'START_TRIP', secret);

    expect(constantTimeEqualHex(startHash, endHash)).toBe(false);
    expect(constantTimeEqualHex(startHash, otherTripHash)).toBe(false);

    const encrypted = encryptTripOtpForCustomer(code, secret);
    expect(encrypted).not.toContain(code);
    expect(decryptTripOtpForCustomer(encrypted, secret)).toBe(code);
    expect(decryptTripOtpForCustomer(encrypted, 'wrong-secret')).toBeNull();
  });

  it('validates 4-digit trip OTP input strictly', () => {
    expect(verifyTripOtpSchema.safeParse({ code: '4829' }).success).toBe(true);
    expect(verifyTripOtpSchema.safeParse({ code: '482' }).success).toBe(false);
    expect(verifyTripOtpSchema.safeParse({ code: '4829', extra: 1 }).success).toBe(false);
  });
});
