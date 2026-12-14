import { describe, expect, it } from 'vitest';
import { driverProfileUpdateSchema } from '@/modules/driver/validation/driver-profile-schema';

const valid = {
  primaryCity: 'Jabalpur',
  experienceYears: 7,
  languagesSpoken: ['hi', 'mr', 'en'],
  transmissionExpertise: ['MANUAL', 'AUTOMATIC'],
  serviceLocalities: ['Andheri West', 'Bandra', 'Juhu'],
};

describe('driver profile update schema', () => {
  it('accepts a complete profile and normalises it', () => {
    const r = driverProfileUpdateSchema.parse({
      ...valid,
      primaryCity: '  Jabalpur ',
      languagesSpoken: ['hi', 'hi', 'en'],
      transmissionExpertise: ['MANUAL', 'MANUAL'],
      serviceLocalities: [' Bandra ', 'bandra', 'Juhu'],
    });
    expect(r.primaryCity).toBe('Jabalpur');
    expect(r.languagesSpoken).toEqual(['hi', 'en']);
    expect(r.transmissionExpertise).toEqual(['MANUAL']);
    expect(r.serviceLocalities).toEqual(['Bandra', 'Juhu']);
  });

  it('defaults localities to none', () => {
    const { serviceLocalities: _omit, ...rest } = valid;
    void _omit;
    expect(driverProfileUpdateSchema.parse(rest).serviceLocalities).toEqual([]);
  });

  it('rejects out-of-range or malformed values', () => {
    const bad: Array<Record<string, unknown>> = [
      { ...valid, primaryCity: 'M' },
      { ...valid, primaryCity: 'x'.repeat(81) },
      { ...valid, experienceYears: -1 },
      { ...valid, experienceYears: 61 },
      { ...valid, experienceYears: 3.5 },
      { ...valid, experienceYears: '5' },
      { ...valid, languagesSpoken: [] },
      { ...valid, languagesSpoken: ['xx'] },
      { ...valid, transmissionExpertise: [] },
      { ...valid, transmissionExpertise: ['ELECTRIC'] },
      { ...valid, serviceLocalities: ['a'] },
      { ...valid, serviceLocalities: ['A1', 'B2', 'C3', 'D4', 'E5', 'F6'] },
    ];
    for (const candidate of bad) {
      expect(driverProfileUpdateSchema.safeParse(candidate).success).toBe(false);
    }
  });

  it('cannot be used to change visibility, eligibility, status, identity or photo (strict)', () => {
    for (const extra of [
      { isPublicVisible: true },
      { isOperationallyEligible: true },
      { onboardingStatus: 'APPROVED' },
      { displayName: 'Someone Else' },
      { profilePhotoKey: 'x' },
      { userId: 'other-user' },
      { isDemoData: true },
    ]) {
      expect(driverProfileUpdateSchema.safeParse({ ...valid, ...extra }).success).toBe(false);
    }
  });
});
