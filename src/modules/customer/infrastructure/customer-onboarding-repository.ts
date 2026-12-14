import { Prisma } from '@/generated/prisma/client';
import { findOrCreateCustomerProfileId } from '@/modules/customer/infrastructure/customer-repository';
import type { CompleteOnboardingInput } from '@/modules/customer/validation/onboarding-schema';
import { normalizeRegistrationNumber } from '@/modules/vehicle/domain/vehicle-rules';
import { prisma, withSerializableRetry } from '@/shared/database/prisma';
import { ConflictError, NotFoundError } from '@/shared/errors';

export interface CustomerOnboardingStateDto {
  userId: string;
  fullName: string;
  defaultCity: string | null;
  preferredLocale: string;
  onboardingCompletedAt: string | null;
  emailNotifications: boolean;
  smsNotifications: boolean;
  whatsappNotifications: boolean;
  vehicleCount: number;
  savedLocationCount: number;
}

export async function getCustomerOnboardingStateRepo(
  userId: string
): Promise<CustomerOnboardingStateDto> {
  const customerProfileId = await findOrCreateCustomerProfileId(userId);
  const [user, profile, prefs, vehicleCount, savedLocationCount] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { fullName: true, preferredLocale: true },
    }),
    prisma.customerProfile.findUnique({
      where: { id: customerProfileId },
      select: { defaultCity: true, onboardingCompletedAt: true },
    }),
    prisma.customerPreference.findUnique({
      where: { customerProfileId },
      select: {
        emailNotifications: true,
        smsNotifications: true,
        whatsappNotifications: true,
      },
    }),
    prisma.customerVehicle.count({ where: { customerProfileId } }),
    prisma.customerSavedLocation.count({ where: { customerProfileId } }),
  ]);

  if (!user || !profile) {
    throw new NotFoundError('Customer profile not found');
  }

  return {
    userId,
    fullName: user.fullName,
    defaultCity: profile.defaultCity,
    preferredLocale: user.preferredLocale,
    onboardingCompletedAt: profile.onboardingCompletedAt
      ? profile.onboardingCompletedAt.toISOString()
      : null,
    emailNotifications: prefs?.emailNotifications ?? true,
    smsNotifications: prefs?.smsNotifications ?? true,
    whatsappNotifications: prefs?.whatsappNotifications ?? false,
    vehicleCount,
    savedLocationCount,
  };
}

export async function completeCustomerOnboardingRepo(
  userId: string,
  input: CompleteOnboardingInput
): Promise<CustomerOnboardingStateDto> {
  const customerProfileId = await findOrCreateCustomerProfileId(userId);
  const now = new Date();

  try {
    await withSerializableRetry(() =>
      prisma.$transaction(
        async (tx) => {
          await tx.user.update({
            where: { id: userId },
            data: {
              fullName: input.fullName,
              preferredLocale: input.preferredLocale,
            },
          });

          await tx.customerProfile.update({
            where: { id: customerProfileId },
            data: {
              defaultCity: input.defaultCity,
              onboardingCompletedAt: now,
            },
          });

          await tx.customerPreference.upsert({
            where: { customerProfileId },
            update: {
              emailNotifications: input.emailNotifications,
              smsNotifications: input.smsNotifications,
              whatsappNotifications: input.whatsappNotifications,
            },
            create: {
              customerProfileId,
              emailNotifications: input.emailNotifications,
              smsNotifications: input.smsNotifications,
              whatsappNotifications: input.whatsappNotifications,
            },
          });

          if (input.vehicle) {
            const normalizedReg = normalizeRegistrationNumber(input.vehicle.registrationNumber);
            if (input.vehicle.isDefault) {
              await tx.customerVehicle.updateMany({
                where: { customerProfileId, isDefault: true },
                data: { isDefault: false },
              });
            }
            await tx.customerVehicle.create({
              data: {
                customerProfileId,
                nickname: input.vehicle.nickname,
                makeModel: input.vehicle.makeModel,
                registrationNumber: normalizedReg,
                transmission: input.vehicle.transmission,
                category: input.vehicle.category,
                fuelType: input.vehicle.fuelType,
                isDefault: input.vehicle.isDefault ?? true,
              },
            });
          }

          if (input.location) {
            if (input.location.isDefault) {
              await tx.customerSavedLocation.updateMany({
                where: { customerProfileId, isDefault: true },
                data: { isDefault: false },
              });
            }
            await tx.customerSavedLocation.create({
              data: {
                customerProfileId,
                label: input.location.label,
                customLabel: input.location.customLabel ?? null,
                addressLine1: input.location.addressLine1,
                addressLine2: input.location.addressLine2 ?? null,
                landmark: input.location.landmark ?? null,
                city: input.location.city,
                state: input.location.state,
                pinCode: input.location.pinCode,
                isDefault: input.location.isDefault ?? true,
              },
            });
          }
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      )
    );
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new ConflictError('A vehicle with this registration number already exists');
    }
    throw err;
  }

  return getCustomerOnboardingStateRepo(userId);
}
