import { Prisma } from '@/generated/prisma/client';
import {
  calculateProfileCompletion,
  type CustomerProfileDto,
} from '@/modules/customer/domain/customer-profile';
import type { CustomerPreferencesDto } from '@/modules/customer/domain/customer-preferences';
import type { UpdateCustomerProfileInput } from '@/modules/customer/validation/customer-schema';
import type { UpdateCustomerPreferencesInput } from '@/modules/customer/validation/customer-preferences-schema';
import { normalizeEmail, normalizeIndianMobile } from '@/modules/identity/domain/identifiers';
import { DEFAULT_LOCALE, isSupportedLocale, type AppLocale } from '@/config/locales';
import { prisma } from '@/shared/database/prisma';
import { ConflictError, NotFoundError } from '@/shared/errors';

function mapProfileToDto(record: {
  id: string;
  userId: string;
  defaultCity: string | null;
  profilePhotoKey: string | null;
  createdAt: Date;
  updatedAt: Date;
  _count: { savedLocations: number };
  user: {
    fullName: string;
    email: string | null;
    emailVerifiedAt: Date | null;
    mobileNumber: string | null;
    mobileVerifiedAt: Date | null;
    preferredLocale: string;
    status: 'PENDING_VERIFICATION' | 'ACTIVE' | 'SUSPENDED' | 'DISABLED';
  };
}): CustomerProfileDto {
  const emailVerified = Boolean(record.user.emailVerifiedAt);
  const mobileVerified = Boolean(record.user.mobileVerifiedAt);

  return {
    userId: record.userId,
    customerProfileId: record.id,
    fullName: record.user.fullName,
    email: record.user.email,
    emailVerified,
    mobileNumber: record.user.mobileNumber,
    mobileVerified,
    preferredLocale: isSupportedLocale(record.user.preferredLocale)
      ? record.user.preferredLocale
      : DEFAULT_LOCALE,
    defaultCity: record.defaultCity,
    profilePhotoKey: record.profilePhotoKey,
    accountStatus: record.user.status,
    completion: calculateProfileCompletion({
      fullName: record.user.fullName,
      mobileVerified,
      email: record.user.email,
      emailVerified,
      defaultCity: record.defaultCity,
      savedLocationsCount: record._count.savedLocations,
    }),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export async function findOrCreateCustomerProfileId(userId: string): Promise<string> {
  const existing = await prisma.customerProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (existing) return existing.id;

  const userExists = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!userExists) {
    throw new NotFoundError('Customer user not found');
  }

  const created = await prisma.customerProfile.create({
    data: { userId },
    select: { id: true },
  });
  return created.id;
}

export async function getCustomerProfileByUserId(userId: string): Promise<CustomerProfileDto> {
  await findOrCreateCustomerProfileId(userId);

  const profile = await prisma.customerProfile.findUnique({
    where: { userId },
    include: {
      _count: { select: { savedLocations: true } },
      user: {
        select: {
          fullName: true,
          email: true,
          emailVerifiedAt: true,
          mobileNumber: true,
          mobileVerifiedAt: true,
          preferredLocale: true,
          status: true,
        },
      },
    },
  });

  if (!profile) {
    throw new NotFoundError('Customer profile not found');
  }

  return mapProfileToDto(profile);
}

export async function updateCustomerProfileByUserId(
  userId: string,
  input: UpdateCustomerProfileInput
): Promise<CustomerProfileDto> {
  await findOrCreateCustomerProfileId(userId);

  const current = await prisma.user.findUnique({
    where: { id: userId },
    select: { normalizedEmail: true, normalizedMobile: true },
  });
  if (!current) {
    throw new NotFoundError('Customer user not found');
  }

  const userUpdate: Prisma.UserUpdateInput = {};
  if (input.fullName !== undefined) {
    userUpdate.fullName = input.fullName;
  }
  if (input.preferredLocale !== undefined) {
    userUpdate.preferredLocale = input.preferredLocale;
  }
  if (input.email !== undefined) {
    if (input.email === null) {
      userUpdate.email = null;
      userUpdate.normalizedEmail = null;
      userUpdate.emailVerifiedAt = null;
    } else {
      const normalized = normalizeEmail(input.email);
      userUpdate.email = input.email.trim();
      userUpdate.normalizedEmail = normalized;
      if (normalized !== current.normalizedEmail) {
        // Never mark a newly submitted email as verified automatically
        userUpdate.emailVerifiedAt = null;
      }
    }
  }
  if (input.mobileNumber !== undefined) {
    const normalizedMobile = normalizeIndianMobile(input.mobileNumber);
    userUpdate.mobileNumber = normalizedMobile;
    userUpdate.normalizedMobile = normalizedMobile;
    if (normalizedMobile !== current.normalizedMobile) {
      // Never mark a newly submitted mobile as verified automatically
      userUpdate.mobileVerifiedAt = null;
    }
  }

  const profileUpdate: Prisma.CustomerProfileUpdateInput = {};
  if (input.defaultCity !== undefined) {
    profileUpdate.defaultCity = input.defaultCity;
  }
  if (input.profilePhotoKey !== undefined) {
    profileUpdate.profilePhotoKey = input.profilePhotoKey;
  }

  try {
    await prisma.$transaction(async (tx) => {
      if (Object.keys(userUpdate).length > 0) {
        await tx.user.update({ where: { id: userId }, data: userUpdate });
      }
      if (Object.keys(profileUpdate).length > 0) {
        await tx.customerProfile.update({ where: { userId }, data: profileUpdate });
      }
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new ConflictError('Email or mobile number is already in use');
    }
    throw err;
  }

  return getCustomerProfileByUserId(userId);
}

export async function getCustomerPreferencesByUserId(
  userId: string
): Promise<CustomerPreferencesDto> {
  const customerProfileId = await findOrCreateCustomerProfileId(userId);

  const [user, prefs] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { preferredLocale: true },
    }),
    prisma.customerPreference.upsert({
      where: { customerProfileId },
      update: {},
      create: { customerProfileId },
    }),
  ]);

  const rawLocale = user?.preferredLocale ?? DEFAULT_LOCALE;
  const preferredLocale: AppLocale = isSupportedLocale(rawLocale) ? rawLocale : DEFAULT_LOCALE;

  return {
    preferredLocale,
    preferredChannel: prefs.preferredChannel,
    emailNotifications: prefs.emailNotifications,
    smsNotifications: prefs.smsNotifications,
    whatsappNotifications: prefs.whatsappNotifications,
    bookingUpdatesEnabled: prefs.bookingUpdatesEnabled,
    marketingConsent: prefs.marketingConsent,
    timeDisplayFormat: prefs.timeDisplayFormat,
    updatedAt: prefs.updatedAt.toISOString(),
  };
}

export async function updateCustomerPreferencesByUserId(
  userId: string,
  input: UpdateCustomerPreferencesInput
): Promise<CustomerPreferencesDto> {
  const customerProfileId = await findOrCreateCustomerProfileId(userId);

  await prisma.$transaction(async (tx) => {
    if (input.preferredLocale !== undefined) {
      await tx.user.update({
        where: { id: userId },
        data: { preferredLocale: input.preferredLocale },
      });
    }

    const prefData: Prisma.CustomerPreferenceUpdateInput = {};
    if (input.preferredChannel !== undefined) prefData.preferredChannel = input.preferredChannel;
    if (input.emailNotifications !== undefined)
      prefData.emailNotifications = input.emailNotifications;
    if (input.smsNotifications !== undefined) prefData.smsNotifications = input.smsNotifications;
    if (input.whatsappNotifications !== undefined)
      prefData.whatsappNotifications = input.whatsappNotifications;
    if (input.bookingUpdatesEnabled !== undefined)
      prefData.bookingUpdatesEnabled = input.bookingUpdatesEnabled;
    if (input.marketingConsent !== undefined) prefData.marketingConsent = input.marketingConsent;
    if (input.timeDisplayFormat !== undefined) prefData.timeDisplayFormat = input.timeDisplayFormat;

    await tx.customerPreference.upsert({
      where: { customerProfileId },
      update: prefData,
      create: {
        customerProfileId,
        preferredChannel: input.preferredChannel ?? 'EMAIL',
        emailNotifications: input.emailNotifications ?? true,
        smsNotifications: input.smsNotifications ?? true,
        whatsappNotifications: input.whatsappNotifications ?? false,
        bookingUpdatesEnabled: input.bookingUpdatesEnabled ?? true,
        marketingConsent: input.marketingConsent ?? false,
        timeDisplayFormat: input.timeDisplayFormat ?? 'HOUR_12',
      },
    });
  });

  return getCustomerPreferencesByUserId(userId);
}
