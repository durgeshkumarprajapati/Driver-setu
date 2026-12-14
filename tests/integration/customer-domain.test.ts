import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createCustomerSavedLocation,
  deleteCustomerSavedLocation,
  getCustomerPreferences,
  getCustomerProfile,
  getCustomerSavedLocation,
  listCustomerSavedLocations,
  setDefaultCustomerSavedLocation,
  updateCustomerPreferences,
  updateCustomerProfile,
  updateCustomerSavedLocation,
} from '@/modules/customer';
import { registerCustomer } from '@/modules/identity';
import { prisma } from '@/shared/database/prisma';
import { NotFoundError } from '@/shared/errors';

describe('customer domain integration (PostgreSQL)', () => {
  const testMobiles = ['+919900220001', '+919900220002'];

  async function cleanup() {
    await prisma.user.deleteMany({
      where: { normalizedMobile: { in: testMobiles } },
    });
  }

  beforeEach(async () => {
    await cleanup();
  });

  afterAll(async () => {
    await cleanup();
  });

  it('retrieves and updates customer profile while resetting verification on email change', async () => {
    const cust = await registerCustomer({
      fullName: 'Meera Krishnan',
      mobileNumber: '+919900220001',
      email: 'meera@example.com',
      password: 'Password123',
      preferredLocale: 'en',
      defaultCity: 'Jabalpur',
    });

    await prisma.user.update({
      where: { id: cust.user.id },
      data: { emailVerifiedAt: new Date(), mobileVerifiedAt: new Date() },
    });

    const initial = await getCustomerProfile(cust.user.id);
    expect(initial.emailVerified).toBe(true);
    expect(initial.defaultCity).toBe('Jabalpur');

    const updated = await updateCustomerProfile(cust.user.id, {
      fullName: 'Meera K.',
      email: 'meera.new@example.com',
      defaultCity: 'Jabalpur',
    });

    expect(updated.fullName).toBe('Meera K.');
    expect(updated.defaultCity).toBe('Jabalpur');
    // Email changed -> must not remain verified
    expect(updated.emailVerified).toBe(false);
  });

  it('enforces saved location CRUD, ownership isolation, and atomic default consistency', async () => {
    const custA = await registerCustomer({
      fullName: 'Customer A',
      mobileNumber: '+919900220001',
      password: 'Password123',
      preferredLocale: 'en',
    });
    const custB = await registerCustomer({
      fullName: 'Customer B',
      mobileNumber: '+919900220002',
      password: 'Password123',
      preferredLocale: 'en',
    });

    const loc1 = await createCustomerSavedLocation(custA.user.id, {
      label: 'HOME',
      addressLine1: '14 Pali Hill',
      city: 'Jabalpur',
      state: 'Madhya Pradesh',
      pinCode: '482002',
      country: 'IN',
      isDefault: true,
    });
    const loc2 = await createCustomerSavedLocation(custA.user.id, {
      label: 'WORK',
      addressLine1: 'BKC Block G',
      city: 'Jabalpur',
      state: 'Madhya Pradesh',
      pinCode: '482003',
      country: 'IN',
      isDefault: false,
    });

    // Horizontal isolation: Customer B cannot read, update, or delete Customer A's location
    await expect(getCustomerSavedLocation(custB.user.id, loc1.id)).rejects.toThrow(NotFoundError);
    await expect(
      updateCustomerSavedLocation(custB.user.id, loc1.id, { city: 'Jabalpur' })
    ).rejects.toThrow(NotFoundError);
    await expect(deleteCustomerSavedLocation(custB.user.id, loc1.id)).rejects.toThrow(
      NotFoundError
    );

    // Concurrent default-location updates preserve exactly one default
    await Promise.all([
      setDefaultCustomerSavedLocation(custA.user.id, loc1.id),
      setDefaultCustomerSavedLocation(custA.user.id, loc2.id),
    ]);

    const allA = await listCustomerSavedLocations(custA.user.id);
    const defaultCount = allA.filter((l) => l.isDefault).length;
    expect(defaultCount).toBe(1);

    // Delete default location leaves clean state
    const currentDefault = allA.find((l) => l.isDefault)!;
    await deleteCustomerSavedLocation(custA.user.id, currentDefault.id);
    const remaining = await listCustomerSavedLocations(custA.user.id);
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!.isDefault).toBe(false);
  });

  it('persists customer preferences and syncs preferredLocale', async () => {
    const cust = await registerCustomer({
      fullName: 'Pref User',
      mobileNumber: '+919900220001',
      password: 'Password123',
      preferredLocale: 'en',
    });

    const initial = await getCustomerPreferences(cust.user.id);
    expect(initial.preferredLocale).toBe('en');

    const updated = await updateCustomerPreferences(cust.user.id, {
      preferredLocale: 'ur',
      preferredChannel: 'SMS',
      timeDisplayFormat: 'HOUR_24',
      marketingConsent: true,
    });

    expect(updated.preferredLocale).toBe('ur');
    expect(updated.preferredChannel).toBe('SMS');
    expect(updated.timeDisplayFormat).toBe('HOUR_24');
    expect(updated.marketingConsent).toBe(true);
  });
});
