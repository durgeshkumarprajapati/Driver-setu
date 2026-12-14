import { describe, expect, it } from 'vitest';
import { normalizeRegistrationNumber } from '@/modules/vehicle/domain/vehicle-rules';
import { createVehicleSchema } from '@/modules/vehicle/validation/vehicle-schema';
import { submitKycDocumentSchema } from '@/modules/driver/validation/kyc-schema';
import {
  reviewKycSchema,
  updatePricingConfigSchema,
} from '@/modules/administration/validation/admin-schema';
import { buildPrivateStorageKey, validatePrivateDocumentUpload } from '@/shared/storage';

describe('Phase 8 domain & validation rules', () => {
  it('normalizes Indian vehicle registration numbers', () => {
    expect(normalizeRegistrationNumber(' mh01ab1234 ')).toBe('MH 01 AB 1234');
    expect(normalizeRegistrationNumber('DL-04-CA-9988')).toBe('DL 04 CA 9988');
  });

  it('validates customer vehicle payload with strict Zod rules', () => {
    const valid = createVehicleSchema.safeParse({
      nickname: 'City Sedan',
      makeModel: 'Honda City',
      registrationNumber: 'KA 05 MJ 4321',
      transmission: 'AUTOMATIC',
      category: 'SEDAN',
      fuelType: 'PETROL',
      isDefault: true,
    });
    expect(valid.success).toBe(true);

    const invalid = createVehicleSchema.safeParse({
      nickname: 'A',
      makeModel: 'Honda City',
      registrationNumber: '12',
      transmission: 'MANUAL',
      category: 'SEDAN',
      fuelType: 'PETROL',
    });
    expect(invalid.success).toBe(false);
  });

  it('builds private KYC storage keys and validates upload metadata', () => {
    expect(() =>
      validatePrivateDocumentUpload({ mimeType: 'application/pdf', sizeBytes: 500_000 })
    ).not.toThrow();

    expect(() =>
      validatePrivateDocumentUpload({ mimeType: 'text/html', sizeBytes: 500 })
    ).toThrow();

    const key = buildPrivateStorageKey('drv-1', 'DRIVING_LICENSE', 'pdf');
    expect(key).toMatch(/^private\/driving_license\/drv-1\/.+\.pdf$/);
  });

  it('validates the KYC text fields (file type/size are checked on the file content instead)', () => {
    const ok = submitKycDocumentSchema.safeParse({
      documentType: 'DRIVING_LICENSE',
      documentNumber: 'MH1420200012345',
      expiresAt: '2040-01-01', // a licence now needs an expiry date
    });
    expect(ok.success).toBe(true);

    // The client can no longer claim a MIME type / size / extension: those keys are rejected (strict)
    const clientClaims = submitKycDocumentSchema.safeParse({
      documentType: 'DRIVING_LICENSE',
      documentNumber: 'MH1420200012345',
      mimeType: 'application/pdf',
      sizeBytes: 1024,
      fileExtension: 'pdf',
      expiresAt: '2040-01-01',
    });
    expect(clientClaims.success).toBe(false);
  });

  it('requires rejectionReason when rejecting a KYC document', () => {
    const missingReason = reviewKycSchema.safeParse({ decision: 'REJECTED' });
    expect(missingReason.success).toBe(false);

    const withReason = reviewKycSchema.safeParse({
      decision: 'REJECTED',
      rejectionReason: 'Document image is blurry',
    });
    expect(withReason.success).toBe(true);
  });

  it('validates admin pricing and commission bounds', () => {
    expect(
      updatePricingConfigSchema.safeParse({
        cityHourlyBasePaise: 35000,
        platformCommissionBps: 1500,
      }).success
    ).toBe(true);
    expect(
      updatePricingConfigSchema.safeParse({ cityHourlyBasePaise: 100, platformCommissionBps: 1500 })
        .success
    ).toBe(false);
    expect(
      updatePricingConfigSchema.safeParse({
        cityHourlyBasePaise: 35000,
        platformCommissionBps: 6000,
      }).success
    ).toBe(false);
  });
});
