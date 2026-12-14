import { Prisma } from '@/generated/prisma/client';
import type { SavedLocationDto } from '@/modules/customer/domain/saved-location';
import type {
  CreateSavedLocationInput,
  UpdateSavedLocationInput,
} from '@/modules/customer/validation/saved-location-schema';
import { normalizeIndianMobile } from '@/modules/identity/domain/identifiers';
import { prisma } from '@/shared/database/prisma';
import { NotFoundError } from '@/shared/errors';
import { findOrCreateCustomerProfileId } from './customer-repository';

async function withSerializableRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2034' &&
        attempt < maxRetries
      ) {
        attempt += 1;
        continue;
      }
      throw err;
    }
  }
}

function mapLocationToDto(row: {
  id: string;
  label: 'HOME' | 'WORK' | 'OTHER';
  customLabel: string | null;
  contactName: string | null;
  contactMobile: string | null;
  addressLine1: string;
  addressLine2: string | null;
  landmark: string | null;
  area: string | null;
  city: string;
  district: string | null;
  state: string;
  pinCode: string | null;
  country: string;
  latitude: number | null;
  longitude: number | null;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}): SavedLocationDto {
  return {
    id: row.id,
    label: row.label,
    customLabel: row.customLabel,
    contactName: row.contactName,
    contactMobile: row.contactMobile,
    addressLine1: row.addressLine1,
    addressLine2: row.addressLine2,
    landmark: row.landmark,
    area: row.area,
    city: row.city,
    district: row.district,
    state: row.state,
    pinCode: row.pinCode,
    country: row.country,
    latitude: row.latitude,
    longitude: row.longitude,
    isDefault: row.isDefault,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listSavedLocationsForUser(userId: string): Promise<SavedLocationDto[]> {
  const customerProfileId = await findOrCreateCustomerProfileId(userId);
  const rows = await prisma.customerSavedLocation.findMany({
    where: { customerProfileId },
    orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
  });
  return rows.map(mapLocationToDto);
}

export async function getSavedLocationForUser(
  userId: string,
  locationId: string
): Promise<SavedLocationDto> {
  const customerProfileId = await findOrCreateCustomerProfileId(userId);
  const row = await prisma.customerSavedLocation.findFirst({
    where: { id: locationId, customerProfileId },
  });
  if (!row) {
    throw new NotFoundError('Saved location not found');
  }
  return mapLocationToDto(row);
}

export async function createSavedLocationForUser(
  userId: string,
  input: CreateSavedLocationInput
): Promise<SavedLocationDto> {
  const customerProfileId = await findOrCreateCustomerProfileId(userId);
  const normalizedContactMobile = input.contactMobile
    ? normalizeIndianMobile(input.contactMobile)
    : null;

  const created = await prisma.$transaction(
    async (tx) => {
      if (input.isDefault) {
        await tx.customerSavedLocation.updateMany({
          where: { customerProfileId, isDefault: true },
          data: { isDefault: false },
        });
      }

      return tx.customerSavedLocation.create({
        data: {
          customerProfileId,
          label: input.label,
          customLabel: input.customLabel ?? null,
          contactName: input.contactName ?? null,
          contactMobile: normalizedContactMobile,
          addressLine1: input.addressLine1,
          addressLine2: input.addressLine2 ?? null,
          landmark: input.landmark ?? null,
          area: input.area ?? null,
          city: input.city,
          district: input.district ?? null,
          state: input.state,
          pinCode: input.pinCode ?? null,
          country: input.country.toUpperCase(),
          latitude: input.latitude ?? null,
          longitude: input.longitude ?? null,
          isDefault: input.isDefault ?? false,
        },
      });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
  );

  return mapLocationToDto(created);
}

export async function updateSavedLocationForUser(
  userId: string,
  locationId: string,
  input: UpdateSavedLocationInput
): Promise<SavedLocationDto> {
  const customerProfileId = await findOrCreateCustomerProfileId(userId);
  const normalizedContactMobile =
    input.contactMobile === undefined
      ? undefined
      : input.contactMobile === null
        ? null
        : normalizeIndianMobile(input.contactMobile);

  const updated = await prisma.$transaction(
    async (tx) => {
      const existing = await tx.customerSavedLocation.findFirst({
        where: { id: locationId, customerProfileId },
        select: { id: true },
      });
      if (!existing) {
        throw new NotFoundError('Saved location not found');
      }

      if (input.isDefault === true) {
        await tx.customerSavedLocation.updateMany({
          where: { customerProfileId, isDefault: true, NOT: { id: locationId } },
          data: { isDefault: false },
        });
      }

      return tx.customerSavedLocation.update({
        where: { id: locationId },
        data: {
          ...(input.label !== undefined ? { label: input.label } : {}),
          ...(input.customLabel !== undefined ? { customLabel: input.customLabel } : {}),
          ...(input.contactName !== undefined ? { contactName: input.contactName } : {}),
          ...(normalizedContactMobile !== undefined
            ? { contactMobile: normalizedContactMobile }
            : {}),
          ...(input.addressLine1 !== undefined ? { addressLine1: input.addressLine1 } : {}),
          ...(input.addressLine2 !== undefined ? { addressLine2: input.addressLine2 } : {}),
          ...(input.landmark !== undefined ? { landmark: input.landmark } : {}),
          ...(input.area !== undefined ? { area: input.area } : {}),
          ...(input.city !== undefined ? { city: input.city } : {}),
          ...(input.district !== undefined ? { district: input.district } : {}),
          ...(input.state !== undefined ? { state: input.state } : {}),
          ...(input.pinCode !== undefined ? { pinCode: input.pinCode } : {}),
          ...(input.country !== undefined ? { country: input.country.toUpperCase() } : {}),
          ...(input.latitude !== undefined ? { latitude: input.latitude } : {}),
          ...(input.longitude !== undefined ? { longitude: input.longitude } : {}),
          ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
        },
      });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
  );

  return mapLocationToDto(updated);
}

export async function deleteSavedLocationForUser(
  userId: string,
  locationId: string
): Promise<void> {
  const customerProfileId = await findOrCreateCustomerProfileId(userId);
  const deleted = await prisma.customerSavedLocation.deleteMany({
    where: { id: locationId, customerProfileId },
  });
  if (deleted.count === 0) {
    throw new NotFoundError('Saved location not found');
  }
}

export async function setDefaultSavedLocationForUser(
  userId: string,
  locationId: string
): Promise<SavedLocationDto> {
  const customerProfileId = await findOrCreateCustomerProfileId(userId);

  const updated = await withSerializableRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const target = await tx.customerSavedLocation.findFirst({
          where: { id: locationId, customerProfileId },
          select: { id: true },
        });
        if (!target) {
          throw new NotFoundError('Saved location not found');
        }

        await tx.customerSavedLocation.updateMany({
          where: { customerProfileId, isDefault: true, NOT: { id: locationId } },
          data: { isDefault: false },
        });

        return tx.customerSavedLocation.update({
          where: { id: locationId },
          data: { isDefault: true },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    )
  );

  return mapLocationToDto(updated);
}
