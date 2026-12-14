import { describe, expect, it } from 'vitest';
import {
  isServiceCity,
  isServicePinCode,
  isServiceState,
  serviceCitySchema,
} from '@/config/service-area';
import { createSavedLocationSchema } from '@/modules/customer/validation/saved-location-schema';
import { createBookingSchema } from '@/modules/booking/validation/booking-schema';

describe('service area (Jabalpur, Madhya Pradesh only)', () => {
  it('accepts Jabalpur spellings and rejects other cities', () => {
    expect(isServiceCity('Jabalpur')).toBe(true);
    expect(isServiceCity('  jabalpur ')).toBe(true);
    expect(isServiceCity('Jabalpur, Madhya Pradesh')).toBe(true);
    expect(isServiceCity('Mumbai')).toBe(false);
    expect(isServiceCity('Bhopal')).toBe(false);
    expect(isServiceCity('')).toBe(false);
    expect(isServiceCity(null)).toBe(false);
  });

  it('accepts Madhya Pradesh and only Jabalpur PIN prefixes', () => {
    expect(isServiceState('Madhya Pradesh')).toBe(true);
    expect(isServiceState('Maharashtra')).toBe(false);
    expect(isServicePinCode('482001')).toBe(true);
    expect(isServicePinCode('400001')).toBe(false);
    expect(isServicePinCode(undefined)).toBe(true);
  });

  it('normalises the city to its canonical name', () => {
    expect(serviceCitySchema.parse(' jabalpur ')).toBe('Jabalpur');
    expect(serviceCitySchema.safeParse('Delhi').success).toBe(false);
  });

  const baseLocation = {
    addressLine1: '12 Napier Town',
    city: 'Jabalpur',
    state: 'Madhya Pradesh',
    pinCode: '482001',
    country: 'IN',
  };

  it('saved locations must be in Jabalpur', () => {
    expect(createSavedLocationSchema.safeParse(baseLocation).success).toBe(true);
    expect(createSavedLocationSchema.safeParse({ ...baseLocation, city: 'Mumbai' }).success).toBe(
      false
    );
    expect(
      createSavedLocationSchema.safeParse({ ...baseLocation, state: 'Maharashtra' }).success
    ).toBe(false);
    expect(
      createSavedLocationSchema.safeParse({ ...baseLocation, pinCode: '400001' }).success
    ).toBe(false);
  });

  it('bookings with a pickup outside Jabalpur are rejected', () => {
    const base = {
      driverProfileId: 'drv',
      bookingType: 'HOURLY' as const,
      pickupAddressText: 'Napier Town',
      scheduledStartAt: new Date(Date.now() + 86_400_000).toISOString(),
      durationHours: 4,
      idempotencyKey: 'key-12345678',
    };
    expect(createBookingSchema.safeParse({ ...base, pickupCity: 'Jabalpur' }).success).toBe(true);
    expect(createBookingSchema.safeParse({ ...base, pickupCity: 'Indore' }).success).toBe(false);
  });
});
