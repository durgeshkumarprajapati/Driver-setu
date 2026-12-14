import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createCustomerVehicle,
  deleteCustomerVehicle,
  listCustomerVehicles,
  setDefaultCustomerVehicle,
  updateCustomerVehicle,
} from '@/modules/vehicle';
import { listDriverKycDocuments, submitDriverKycDocument } from '@/modules/driver';
import {
  getAdminPricingConfig,
  listAdminKycQueue,
  reviewKycDocument,
  updateAdminPricingConfig,
} from '@/modules/administration';
import { searchEligibleDrivers } from '@/modules/discovery';
import { registerCustomer, registerDriver } from '@/modules/identity';
import { prisma } from '@/shared/database/prisma';
import { MemoryPrivateFileStorage } from '@/shared/storage/providers/memory-private';
import { setPrivateFileStorageForTesting } from '@/shared/storage/provider-factory';
import { jpegUpload, pdfUpload } from '../helpers/kyc-files';
import { NotFoundError } from '@/shared/errors';

describe('Phase 8 vehicles, KYC, and admin integration (PostgreSQL)', () => {
  const testMobiles = ['+919900880001', '+919900880002', '+919900880003', '+919900880004'];

  async function cleanup() {
    await prisma.adminAuditLog.deleteMany({
      where: {
        action: { in: ['KYC_APPROVED', 'KYC_REJECTED', 'PRICING_CONFIG_UPDATED'] },
      },
    });
    await prisma.user.deleteMany({
      where: { normalizedMobile: { in: testMobiles } },
    });
  }

  beforeEach(async () => {
    setPrivateFileStorageForTesting(new MemoryPrivateFileStorage());
    await cleanup();
  });

  afterAll(async () => {
    setPrivateFileStorageForTesting(null);
    await cleanup();
  });

  it('manages customer vehicles with ownership isolation and single default invariant', async () => {
    const cust1 = await registerCustomer({
      fullName: 'Vikram Nair',
      mobileNumber: '+919900880001',
      password: 'Password123',
      preferredLocale: 'en',
      defaultCity: 'Jabalpur',
    });
    const cust2 = await registerCustomer({
      fullName: 'Other Customer',
      mobileNumber: '+919900880002',
      password: 'Password123',
      preferredLocale: 'en',
      defaultCity: 'Jabalpur',
    });

    const v1 = await createCustomerVehicle(cust1.user.id, {
      nickname: 'Daily Hatchback',
      makeModel: 'Maruti Swift',
      registrationNumber: 'mh 01 ab 1111',
      transmission: 'MANUAL',
      category: 'HATCHBACK',
      fuelType: 'PETROL',
      isDefault: true,
    });
    expect(v1.registrationNumber).toBe('MH 01 AB 1111');
    expect(v1.isDefault).toBe(true);

    const v2 = await createCustomerVehicle(cust1.user.id, {
      nickname: 'Weekend SUV',
      makeModel: 'Hyundai Creta',
      registrationNumber: 'MH 02 CD 2222',
      transmission: 'AUTOMATIC',
      category: 'SUV',
      fuelType: 'DIESEL',
      isDefault: false,
    });

    await Promise.all([
      setDefaultCustomerVehicle(cust1.user.id, v2.id),
      setDefaultCustomerVehicle(cust1.user.id, v1.id),
    ]);

    const afterConcurrent = await listCustomerVehicles(cust1.user.id);
    const defaults = afterConcurrent.filter((v) => v.isDefault);
    expect(defaults).toHaveLength(1);

    const updated = await updateCustomerVehicle(cust1.user.id, v2.id, {
      nickname: 'Highway SUV',
    });
    expect(updated.nickname).toBe('Highway SUV');

    await expect(
      updateCustomerVehicle(cust2.user.id, v1.id, { nickname: 'Hijack' })
    ).rejects.toBeInstanceOf(NotFoundError);

    await expect(deleteCustomerVehicle(cust2.user.id, v1.id)).rejects.toBeInstanceOf(NotFoundError);

    await deleteCustomerVehicle(cust1.user.id, v2.id);
    const remaining = await listCustomerVehicles(cust1.user.id);
    expect(remaining).toHaveLength(1);
  });

  it('submits driver KYC privately and completes admin review with audit trail', async () => {
    const drv = await registerDriver({
      fullName: 'Suresh Yadav',
      mobileNumber: '+919900880003',
      password: 'Password123',
      preferredLocale: 'hi',
      primaryCity: 'Jabalpur',
    });
    // Customers only see drivers who entered their experience (set via the profile form in the app)
    await prisma.driverProfile.update({
      where: { userId: drv.user.id },
      data: { experienceYears: 3 },
    });

    const adminUser = await prisma.user.create({
      data: {
        fullName: 'Phase8 Admin',
        normalizedMobile: '+919900880004',
        passwordHash: 'hash',
        roleAssignments: { create: { role: 'ADMIN' } },
      },
    });

    const doc = await submitDriverKycDocument(
      drv.user.id,
      {
        documentType: 'DRIVING_LICENSE',
        documentNumber: 'DL1420200012345',
      },
      pdfUpload()
    );

    expect(doc.status).toBe('PENDING');
    expect(doc.documentNumberMasked).toMatch(/^X+-2345$/);
    expect(doc.storageKey).toMatch(/^kyc\/.+\.pdf$/);
    expect(doc.hasFile).toBe(true);

    const drvProfilePending = await prisma.driverProfile.findUnique({
      where: { userId: drv.user.id },
      select: { onboardingStatus: true },
    });
    expect(drvProfilePending?.onboardingStatus).toBe('KYC_PENDING');

    const docIdProof = await submitDriverKycDocument(
      drv.user.id,
      {
        documentType: 'IDENTITY_PROOF',
        documentNumber: '123456789012',
      },
      jpegUpload()
    );

    const driverDocs = await listDriverKycDocuments(drv.user.id);
    expect(driverDocs).toHaveLength(2);

    const queue = await listAdminKycQueue();
    expect(queue.some((q) => q.id === doc.id)).toBe(true);

    const visibility = async () => {
      const profile = await prisma.driverProfile.findUnique({
        where: { userId: drv.user.id },
        select: { id: true, isOperationallyEligible: true, isPublicVisible: true },
      });
      const found = (await searchEligibleDrivers({ page: 1, pageSize: 50 })).drivers.some(
        (d) => d.driverProfileId === profile!.id
      );
      return {
        eligible: profile!.isOperationallyEligible,
        visible: profile!.isPublicVisible,
        found,
      };
    };
    // Registered + documents submitted: still hidden from customers
    expect(await visibility()).toEqual({ eligible: false, visible: false, found: false });

    const reviewed = await reviewKycDocument(adminUser.id, doc.id, {
      decision: 'APPROVED',
    });
    expect(reviewed.status).toBe('APPROVED');
    expect(reviewed.onboardingStatus).toBe('KYC_PENDING');
    // One of the two core documents approved is not enough to go live
    expect(await visibility()).toEqual({ eligible: false, visible: false, found: false });

    const reviewed2 = await reviewKycDocument(adminUser.id, docIdProof.id, {
      decision: 'APPROVED',
    });
    expect(reviewed2.status).toBe('APPROVED');
    expect(reviewed2.onboardingStatus).toBe('APPROVED');

    const drvProfileApproved = await prisma.driverProfile.findUnique({
      where: { userId: drv.user.id },
      select: { onboardingStatus: true },
    });
    expect(drvProfileApproved?.onboardingStatus).toBe('APPROVED');
    // KYC sign-off (licence + identity proof) makes the driver discoverable to customers
    expect(await visibility()).toEqual({ eligible: true, visible: true, found: true });

    // A later rejection of a core document takes the driver back out of discovery
    const rejected = await reviewKycDocument(adminUser.id, docIdProof.id, {
      decision: 'REJECTED',
      rejectionReason: 'Photo unreadable',
    });
    expect(rejected.onboardingStatus).toBe('KYC_PENDING');
    expect(await visibility()).toEqual({ eligible: false, visible: false, found: false });

    // Re-approval restores it
    await reviewKycDocument(adminUser.id, docIdProof.id, { decision: 'APPROVED' });
    expect(await visibility()).toEqual({ eligible: true, visible: true, found: true });

    // An admin suspension is never lifted by reviewing a document
    await prisma.driverProfile.update({
      where: { userId: drv.user.id },
      data: {
        onboardingStatus: 'SUSPENDED',
        isOperationallyEligible: false,
        isPublicVisible: false,
      },
    });
    const afterSuspend = await reviewKycDocument(adminUser.id, doc.id, { decision: 'APPROVED' });
    expect(afterSuspend.onboardingStatus).toBe('SUSPENDED');
    expect(await visibility()).toEqual({ eligible: false, visible: false, found: false });

    const audit = await prisma.adminAuditLog.findFirst({
      where: { adminUserId: adminUser.id, action: 'KYC_APPROVED', targetId: doc.id },
    });
    expect(audit).not.toBeNull();
  });

  it('reads and updates admin pricing and commission configuration', async () => {
    const adminUser = await prisma.user.create({
      data: {
        fullName: 'Pricing Admin',
        normalizedMobile: '+919900880004',
        passwordHash: 'hash',
        roleAssignments: { create: { role: 'ADMIN' } },
      },
    });

    const before = await getAdminPricingConfig();
    expect(before.cityHourlyBasePaise).toBeGreaterThan(0);

    const updated = await updateAdminPricingConfig(adminUser.id, {
      cityHourlyBasePaise: before.cityHourlyBasePaise,
      platformCommissionBps: 1250,
    });
    expect(updated.cityHourlyBasePaise).toBe(before.cityHourlyBasePaise);
    expect(updated.platformCommissionBps).toBe(1250);

    const audit = await prisma.adminAuditLog.findFirst({
      where: { adminUserId: adminUser.id, action: 'PRICING_CONFIG_UPDATED' },
    });
    expect(audit).not.toBeNull();

    // Restore demo defaults
    await updateAdminPricingConfig(adminUser.id, {
      cityHourlyBasePaise: before.cityHourlyBasePaise,
      platformCommissionBps: before.platformCommissionBps,
    });
  });
});
