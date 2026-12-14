import { describe, expect, it } from 'vitest';
import { calculateProfileCompletion } from '@/modules/customer/domain/customer-profile';
import {
  areCoordinatesValid,
  isValidIndianPinCode,
  isValidPostalCodeForCountry,
} from '@/modules/customer/domain/saved-location';
import { updateCustomerProfileSchema } from '@/modules/customer/validation/customer-schema';
import { createSavedLocationSchema } from '@/modules/customer/validation/saved-location-schema';
import { updateCustomerPreferencesSchema } from '@/modules/customer/validation/customer-preferences-schema';

describe('customer domain unit rules', () => {
  it('calculates profile completion percentage accurately', () => {
    const partial = calculateProfileCompletion({
      fullName: 'Meera Krishnan',
      mobileVerified: false,
      email: null,
      emailVerified: false,
      defaultCity: null,
      savedLocationsCount: 0,
    });
    expect(partial.percentage).toBe(17);
    expect(partial.isBasicComplete).toBe(false);

    const complete = calculateProfileCompletion({
      fullName: 'Meera Krishnan',
      mobileVerified: true,
      email: 'meera@example.com',
      emailVerified: true,
      defaultCity: 'Jabalpur',
      savedLocationsCount: 2,
    });
    expect(complete.percentage).toBe(100);
    expect(complete.isBasicComplete).toBe(true);
  });

  it('validates Indian PIN codes and international postal codes', () => {
    expect(isValidIndianPinCode('482002')).toBe(true);
    expect(isValidIndianPinCode('000050')).toBe(false);
    expect(isValidIndianPinCode('40005')).toBe(false);
    expect(isValidPostalCodeForCountry('SW1A 1AA', 'GB')).toBe(true);
  });

  it('validates coordinates only when both are finite and in range', () => {
    expect(areCoordinatesValid(19.076, 72.8777)).toBe(true);
    expect(areCoordinatesValid(null, null)).toBe(true);
    expect(areCoordinatesValid(19.076, null)).toBe(false);
    expect(areCoordinatesValid(95, 72.8777)).toBe(false);
  });

  it('rejects mass-assignment fields in profile, location, and preference schemas', () => {
    expect(
      updateCustomerProfileSchema.safeParse({
        fullName: 'Test',
        role: 'ADMIN',
      }).success
    ).toBe(false);

    expect(
      createSavedLocationSchema.safeParse({
        addressLine1: '12 Marine Drive',
        city: 'Jabalpur',
        state: 'Madhya Pradesh',
        pinCode: '482001',
        country: 'IN',
        userId: 'other-user',
      }).success
    ).toBe(false);

    expect(
      updateCustomerPreferencesSchema.safeParse({
        preferredLocale: 'fr',
      }).success
    ).toBe(false);
  });
});
