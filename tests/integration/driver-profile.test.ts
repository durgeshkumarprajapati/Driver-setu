import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { searchEligibleDrivers } from '@/modules/discovery';
import {
  getDriverProfileDetails,
  getDriverVisibility,
  updateDriverProfileDetails,
} from '@/modules/driver';
import { registerDriver } from '@/modules/identity';
import { prisma } from '@/shared/database/prisma';

describe('driver profile details (PostgreSQL)', () => {
  const mobiles = ['+919900550001', '+919900550002'];
  const cleanup = () => prisma.user.deleteMany({ where: { normalizedMobile: { in: mobiles } } });

  beforeEach(async () => {
    await cleanup();
  });
  afterAll(async () => {
    await cleanup();
  });

  const drivers = async () => ({
    a: await registerDriver({
      fullName: 'Profile Driver A',
      mobileNumber: mobiles[0]!,
      password: 'Password123',
      preferredLocale: 'en',
      primaryCity: 'Jabalpur',
    }),
    b: await registerDriver({
      fullName: 'Profile Driver B',
      mobileNumber: mobiles[1]!,
      password: 'Password123',
      preferredLocale: 'en',
      primaryCity: 'Jabalpur',
    }),
  });

  const input = {
    primaryCity: 'Jabalpur',
    experienceYears: 7,
    languagesSpoken: ['hi', 'mr'] as ('hi' | 'mr')[],
    transmissionExpertise: ['MANUAL'] as 'MANUAL'[],
    serviceLocalities: ['Andheri West', 'Bandra'],
  };

  it('persists the details, replaces service areas, and never touches eligibility, visibility or status', async () => {
    const { a, b } = await drivers();
    const before = await prisma.driverProfile.findUnique({ where: { userId: a.user.id } });
    expect(before).toMatchObject({
      isPublicVisible: false,
      isOperationallyEligible: false,
      onboardingStatus: 'REGISTERED',
    });

    const saved = await updateDriverProfileDetails(a.user.id, { ...input });
    expect(saved).toMatchObject({
      primaryCity: 'Jabalpur',
      experienceYears: 7,
      languagesSpoken: ['hi', 'mr'],
      transmissionExpertise: ['MANUAL'],
      serviceLocalities: ['Andheri West', 'Bandra'],
      onboardingStatus: 'REGISTERED',
    });

    const after = await prisma.driverProfile.findUnique({
      where: { userId: a.user.id },
      select: {
        isPublicVisible: true,
        isOperationallyEligible: true,
        onboardingStatus: true,
        displayName: true,
      },
    });
    expect(after).toMatchObject({
      isPublicVisible: false,
      isOperationallyEligible: false,
      onboardingStatus: 'REGISTERED',
    });
    expect(after?.displayName).toBe(before?.displayName);

    // Saving again replaces (not appends) the service areas
    const again = await updateDriverProfileDetails(a.user.id, {
      ...input,
      serviceLocalities: ['Juhu'],
    });
    expect(again.serviceLocalities).toEqual(['Juhu']);
    expect(
      await prisma.driverServiceArea.count({ where: { driverProfile: { userId: a.user.id } } })
    ).toBe(1);

    // Another driver is untouched
    const other = await getDriverProfileDetails(b.user.id);
    expect(other).toMatchObject({
      primaryCity: 'Jabalpur',
      experienceYears: null,
      languagesSpoken: [],
      transmissionExpertise: [],
      serviceLocalities: [],
    });
  });

  it('is invisible to customers until approved, then findable by exactly the details the driver entered', async () => {
    const { a } = await drivers();
    await updateDriverProfileDetails(a.user.id, { ...input });
    const profile = await prisma.driverProfile.findUnique({
      where: { userId: a.user.id },
      select: { id: true },
    });
    const find = async (q: Record<string, unknown>) =>
      (await searchEligibleDrivers({ page: 1, pageSize: 50, ...q })).drivers.some(
        (d) => d.driverProfileId === profile!.id
      );

    // Profile complete but not approved: still hidden, whatever the filters
    expect(await find({})).toBe(false);
    expect(await find({ language: 'hi' })).toBe(false);

    // KYC approval (simulated by the same flags the approval sets) publishes it
    await prisma.driverProfile.update({
      where: { id: profile!.id },
      data: { isOperationallyEligible: true, isPublicVisible: true, onboardingStatus: 'APPROVED' },
    });
    expect(await find({})).toBe(true);
    expect(await find({ city: 'Jabalpur' })).toBe(true);
    expect(await find({ language: 'hi' })).toBe(true);
    expect(await find({ language: 'ta' })).toBe(false);
    expect(await find({ transmission: 'MANUAL' })).toBe(true);
    expect(await find({ transmission: 'AUTOMATIC' })).toBe(false);
    expect(await find({ minExperienceYears: 5 })).toBe(true);
    expect(await find({ minExperienceYears: 10 })).toBe(false);
  });

  it('keeps a driver hidden, and the profile incomplete, until experience is entered', async () => {
    const { a } = await drivers();
    const profile = await prisma.driverProfile.findUniqueOrThrow({
      where: { userId: a.user.id },
      select: { id: true, experienceYears: true },
    });
    expect(profile.experienceYears).toBeNull();

    // Approved and published, languages + transmission set, but no experience entered
    await prisma.driverProfile.update({
      where: { id: profile.id },
      data: {
        isOperationallyEligible: true,
        isPublicVisible: true,
        onboardingStatus: 'APPROVED',
        languagesSpoken: ['hi'],
        transmissionExpertise: ['MANUAL'],
      },
    });
    const listed = async () =>
      (await searchEligibleDrivers({ page: 1, pageSize: 50 })).drivers.some(
        (d) => d.driverProfileId === profile.id
      );
    expect(await listed()).toBe(false);
    expect((await getDriverVisibility(a.user.id)).profileComplete).toBe(false);
    expect((await getDriverVisibility(a.user.id)).visible).toBe(false);

    // Entering experience (even 0 = a brand-new driver) completes the profile and lists them
    await updateDriverProfileDetails(a.user.id, { ...input, experienceYears: 0 });
    expect(await listed()).toBe(true);
    expect((await getDriverVisibility(a.user.id)).profileComplete).toBe(true);
  });

  it('explains exactly why a driver is hidden, and agrees with what customer search returns', async () => {
    const { a } = await drivers();
    const profile = await prisma.driverProfile.findUnique({
      where: { userId: a.user.id },
      select: { id: true },
    });
    const listed = async () =>
      (await searchEligibleDrivers({ page: 1, pageSize: 50 })).drivers.some(
        (d) => d.driverProfileId === profile!.id
      );

    // New driver: nothing done
    let v = await getDriverVisibility(a.user.id);
    expect(v.visible).toBe(false);
    expect(v.checks).toMatchObject({
      accountActive: true,
      notSuspended: true,
      licenceApproved: false,
      identityApproved: false,
      onboardingApproved: false,
      published: false,
    });
    expect(v.publishPending).toBe(false);
    expect(v.documents).toEqual({ licence: 'NONE', identity: 'NONE' });
    expect(await listed()).toBe(v.visible);

    // Documents approved and onboarding APPROVED, but the publish flags are missing (the pre-fix state)
    await prisma.driverKycDocument.createMany({
      data: (['DRIVING_LICENSE', 'IDENTITY_PROOF'] as const).map((documentType, i) => ({
        driverProfileId: profile!.id,
        documentType,
        documentNumberMasked: 'XXXX-0000',
        storageKey: `private/test/${profile!.id}/${i}`,
        mimeType: 'application/pdf',
        sizeBytes: 1000,
        status: 'APPROVED' as const,
      })),
    });
    await prisma.driverProfile.update({
      where: { id: profile!.id },
      data: { onboardingStatus: 'APPROVED' },
    });
    v = await getDriverVisibility(a.user.id);
    expect(v.checks).toMatchObject({
      licenceApproved: true,
      identityApproved: true,
      onboardingApproved: true,
      published: false,
    });
    expect(v.visible).toBe(false);
    expect(v.publishPending).toBe(true);
    expect(await listed()).toBe(false);

    // Published: visible, and customer search agrees
    await prisma.driverProfile.update({
      where: { id: profile!.id },
      data: { isOperationallyEligible: true, isPublicVisible: true, experienceYears: 3 },
    });
    v = await getDriverVisibility(a.user.id);
    expect(v.visible).toBe(true);
    expect(v.publishPending).toBe(false);
    expect(await listed()).toBe(true);
    expect(v.profileComplete).toBe(false); // no languages/transmission entered yet
    expect(v.hasUpcomingAvailability).toBe(false);

    // Suspension hides again, and the checklist says why
    await prisma.driverProfile.update({
      where: { id: profile!.id },
      data: { onboardingStatus: 'SUSPENDED' },
    });
    v = await getDriverVisibility(a.user.id);
    expect(v.checks.notSuspended).toBe(false);
    expect(v.visible).toBe(false);
    expect(await listed()).toBe(false);
  });
});
