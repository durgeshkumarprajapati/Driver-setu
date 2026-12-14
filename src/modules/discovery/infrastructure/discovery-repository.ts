import { SERVICE_AREA } from '@/config/service-area';
import type { Prisma } from '@/generated/prisma/client';
import type { DiscoveryQueryInput } from '@/modules/discovery/validation/discovery-schema';
import { prisma } from '@/shared/database/prisma';
import { NotFoundError, ValidationError } from '@/shared/errors';

export interface PublicDriverSummaryDto {
  driverProfileId: string;
  displayName: string;
  primaryCity: string | null;
  bio: string | null;
  experienceYears: number | null;
  languagesSpoken: string[];
  transmissionExpertise: string[];
  serviceAreas: Array<{ city: string; area: string | null; state: string | null }>;
  isDemoData: boolean;
}

export interface DiscoveryResultDto {
  drivers: PublicDriverSummaryDto[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

function mapDriverToPublicDto(row: {
  id: string;
  displayName: string | null;
  primaryCity: string | null;
  bio: string | null;
  experienceYears: number | null;
  languagesSpoken: string[];
  transmissionExpertise: string[];
  isDemoData: boolean;
  user: { fullName: string };
  serviceAreas: Array<{ city: string; area: string | null; state: string | null }>;
}): PublicDriverSummaryDto {
  return {
    driverProfileId: row.id,
    displayName: row.displayName ?? row.user.fullName,
    primaryCity: row.primaryCity,
    bio: row.bio,
    experienceYears: row.experienceYears,
    languagesSpoken: row.languagesSpoken,
    transmissionExpertise: row.transmissionExpertise,
    serviceAreas: row.serviceAreas,
    isDemoData: row.isDemoData,
  };
}

export async function searchEligibleDriversRepo(
  query: DiscoveryQueryInput
): Promise<DiscoveryResultDto> {
  if ((query.startAt && !query.endAt) || (!query.startAt && query.endAt)) {
    throw new ValidationError('Both startAt and endAt are required when filtering by availability');
  }

  let windowStart: Date | undefined;
  let windowEnd: Date | undefined;
  if (query.startAt && query.endAt) {
    windowStart = new Date(query.startAt);
    windowEnd = new Date(query.endAt);
    if (windowEnd <= windowStart) {
      throw new ValidationError('endAt must be after startAt');
    }
  }

  const where: Prisma.DriverProfileWhereInput = {
    isOperationallyEligible: true,
    isPublicVisible: true,
    // Customers must be able to see how experienced a driver is: profiles without it stay hidden.
    experienceYears: { not: null },
    onboardingStatus: { not: 'SUSPENDED' },
    user: { status: 'ACTIVE' },
    // Launch area: only Jabalpur drivers are discoverable (query.city is accepted but ignored
    // until more cities are enabled — see src/config/service-area.ts).
    OR: [
      { primaryCity: { equals: SERVICE_AREA.city, mode: 'insensitive' } },
      {
        serviceAreas: {
          some: { city: { equals: SERVICE_AREA.city, mode: 'insensitive' } },
        },
      },
    ],
    ...(query.language ? { languagesSpoken: { has: query.language } } : {}),
    ...(query.transmission ? { transmissionExpertise: { has: query.transmission } } : {}),
    ...(query.minExperienceYears !== undefined
      ? { experienceYears: { gte: query.minExperienceYears } }
      : {}),
    ...(windowStart && windowEnd
      ? {
          AND: [
            {
              availabilitySlots: {
                some: {
                  status: 'AVAILABLE',
                  startAt: { lte: windowStart },
                  endAt: { gte: windowEnd },
                },
              },
            },
            {
              availabilitySlots: {
                none: {
                  status: 'UNAVAILABLE',
                  startAt: { lt: windowEnd },
                  endAt: { gt: windowStart },
                },
              },
            },
            {
              bookings: {
                none: {
                  status: { in: ['REQUESTED', 'ACCEPTED'] },
                  scheduledStartAt: { lt: windowEnd },
                  scheduledEndAt: { gt: windowStart },
                },
              },
            },
          ],
        }
      : {}),
  };

  const skip = (query.page - 1) * query.pageSize;

  const [total, rows] = await Promise.all([
    prisma.driverProfile.count({ where }),
    prisma.driverProfile.findMany({
      where,
      skip,
      take: query.pageSize,
      orderBy: [{ experienceYears: { sort: 'desc', nulls: 'last' } }, { createdAt: 'asc' }],
      select: {
        id: true,
        displayName: true,
        primaryCity: true,
        bio: true,
        experienceYears: true,
        languagesSpoken: true,
        transmissionExpertise: true,
        isDemoData: true,
        user: { select: { fullName: true } },
        serviceAreas: {
          select: { city: true, area: true, state: true },
          orderBy: { city: 'asc' },
        },
      },
    }),
  ]);

  return {
    drivers: rows.map(mapDriverToPublicDto),
    pagination: {
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    },
  };
}

export async function getEligibleDriverProfileRepo(
  driverProfileId: string
): Promise<PublicDriverSummaryDto> {
  const row = await prisma.driverProfile.findFirst({
    where: {
      id: driverProfileId,
      isOperationallyEligible: true,
      isPublicVisible: true,
      onboardingStatus: { not: 'SUSPENDED' },
      user: { status: 'ACTIVE' },
    },
    select: {
      id: true,
      displayName: true,
      primaryCity: true,
      bio: true,
      experienceYears: true,
      languagesSpoken: true,
      transmissionExpertise: true,
      isDemoData: true,
      user: { select: { fullName: true } },
      serviceAreas: {
        select: { city: true, area: true, state: true },
        orderBy: { city: 'asc' },
      },
    },
  });

  if (!row) {
    throw new NotFoundError('Driver profile not found or not currently eligible');
  }

  return mapDriverToPublicDto(row);
}
