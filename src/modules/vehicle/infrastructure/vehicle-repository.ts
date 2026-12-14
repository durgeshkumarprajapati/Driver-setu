import { Prisma } from '@/generated/prisma/client';
import { findOrCreateCustomerProfileId } from '@/modules/customer/infrastructure/customer-repository';
import {
  normalizeRegistrationNumber,
  type CustomerVehicleDto,
} from '@/modules/vehicle/domain/vehicle-rules';
import type {
  CreateVehicleInput,
  UpdateVehicleInput,
} from '@/modules/vehicle/validation/vehicle-schema';
import { prisma, withSerializableRetry } from '@/shared/database/prisma';
import { ConflictError, NotFoundError } from '@/shared/errors';

function mapVehicleToDto(row: {
  id: string;
  nickname: string;
  makeModel: string;
  registrationNumber: string;
  transmission: 'MANUAL' | 'AUTOMATIC';
  category: 'HATCHBACK' | 'SEDAN' | 'SUV' | 'LUXURY';
  fuelType: 'PETROL' | 'DIESEL' | 'CNG' | 'ELECTRIC' | 'HYBRID';
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}): CustomerVehicleDto {
  return {
    id: row.id,
    nickname: row.nickname,
    makeModel: row.makeModel,
    registrationNumber: row.registrationNumber,
    transmission: row.transmission,
    category: row.category,
    fuelType: row.fuelType,
    isDefault: row.isDefault,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listCustomerVehiclesRepo(userId: string): Promise<CustomerVehicleDto[]> {
  const customerProfileId = await findOrCreateCustomerProfileId(userId);
  const rows = await prisma.customerVehicle.findMany({
    where: { customerProfileId },
    orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
  });
  return rows.map(mapVehicleToDto);
}

export async function createCustomerVehicleRepo(
  userId: string,
  input: CreateVehicleInput
): Promise<CustomerVehicleDto> {
  const customerProfileId = await findOrCreateCustomerProfileId(userId);
  const registrationNumber = normalizeRegistrationNumber(input.registrationNumber);

  try {
    const created = await withSerializableRetry(() =>
      prisma.$transaction(
        async (tx) => {
          if (input.isDefault) {
            await tx.customerVehicle.updateMany({
              where: { customerProfileId, isDefault: true },
              data: { isDefault: false },
            });
          }

          return tx.customerVehicle.create({
            data: {
              customerProfileId,
              nickname: input.nickname,
              makeModel: input.makeModel,
              registrationNumber,
              transmission: input.transmission,
              category: input.category,
              fuelType: input.fuelType,
              isDefault: input.isDefault ?? false,
            },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      )
    );
    return mapVehicleToDto(created);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new ConflictError('This vehicle registration number is already saved');
    }
    throw err;
  }
}

export async function updateCustomerVehicleRepo(
  userId: string,
  vehicleId: string,
  input: UpdateVehicleInput
): Promise<CustomerVehicleDto> {
  const customerProfileId = await findOrCreateCustomerProfileId(userId);
  const registrationNumber = input.registrationNumber
    ? normalizeRegistrationNumber(input.registrationNumber)
    : undefined;

  try {
    const updated = await withSerializableRetry(() =>
      prisma.$transaction(
        async (tx) => {
          const existing = await tx.customerVehicle.findFirst({
            where: { id: vehicleId, customerProfileId },
            select: { id: true },
          });
          if (!existing) {
            throw new NotFoundError('Vehicle not found');
          }

          if (input.isDefault === true) {
            await tx.customerVehicle.updateMany({
              where: { customerProfileId, isDefault: true, NOT: { id: vehicleId } },
              data: { isDefault: false },
            });
          }

          return tx.customerVehicle.update({
            where: { id: vehicleId },
            data: {
              ...(input.nickname !== undefined ? { nickname: input.nickname } : {}),
              ...(input.makeModel !== undefined ? { makeModel: input.makeModel } : {}),
              ...(registrationNumber !== undefined ? { registrationNumber } : {}),
              ...(input.transmission !== undefined ? { transmission: input.transmission } : {}),
              ...(input.category !== undefined ? { category: input.category } : {}),
              ...(input.fuelType !== undefined ? { fuelType: input.fuelType } : {}),
              ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
            },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      )
    );
    return mapVehicleToDto(updated);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new ConflictError('This vehicle registration number is already saved');
    }
    throw err;
  }
}

export async function deleteCustomerVehicleRepo(userId: string, vehicleId: string): Promise<void> {
  const customerProfileId = await findOrCreateCustomerProfileId(userId);
  const deleted = await prisma.customerVehicle.deleteMany({
    where: { id: vehicleId, customerProfileId },
  });
  if (deleted.count === 0) {
    throw new NotFoundError('Vehicle not found');
  }
}

export async function setDefaultCustomerVehicleRepo(
  userId: string,
  vehicleId: string
): Promise<CustomerVehicleDto> {
  const customerProfileId = await findOrCreateCustomerProfileId(userId);

  const updated = await withSerializableRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const target = await tx.customerVehicle.findFirst({
          where: { id: vehicleId, customerProfileId },
          select: { id: true },
        });
        if (!target) {
          throw new NotFoundError('Vehicle not found');
        }

        await tx.customerVehicle.updateMany({
          where: { customerProfileId, isDefault: true, NOT: { id: vehicleId } },
          data: { isDefault: false },
        });

        return tx.customerVehicle.update({
          where: { id: vehicleId },
          data: { isDefault: true },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    )
  );

  return mapVehicleToDto(updated);
}
