import { maybeSyncDocumentExpiry } from '@/modules/driver/application/document-expiry-service';
import { classifyExpiry } from '@/modules/driver/domain/document-expiry';
import { getDriverProfileIdForUser } from '@/modules/driver/infrastructure/driver-availability-repository';
import type { DriverProfileUpdateInput } from '@/modules/driver/validation/driver-profile-schema';
import { prisma } from '@/shared/database/prisma';

export interface DriverProfileDetailsDto {
  primaryCity: string | null;
  experienceYears: number | null;
  languagesSpoken: string[];
  transmissionExpertise: string[];
  serviceLocalities: string[];
  onboardingStatus: string;
}

export async function getDriverProfileDetailsRepo(
  userId: string
): Promise<DriverProfileDetailsDto> {
  const id = await getDriverProfileIdForUser(userId);
  const p = await prisma.driverProfile.findUniqueOrThrow({
    where: { id },
    select: {
      primaryCity: true,
      experienceYears: true,
      languagesSpoken: true,
      transmissionExpertise: true,
      onboardingStatus: true,
      serviceAreas: { select: { area: true }, orderBy: { createdAt: 'asc' } },
    },
  });
  return {
    primaryCity: p.primaryCity,
    experienceYears: p.experienceYears,
    languagesSpoken: p.languagesSpoken,
    transmissionExpertise: p.transmissionExpertise,
    onboardingStatus: p.onboardingStatus,
    serviceLocalities: p.serviceAreas.map((s) => s.area).filter((a): a is string => Boolean(a)),
  };
}

/**
 * Updates ONLY the public profile details the driver may edit. Never touches onboardingStatus,
 * isOperationallyEligible, isPublicVisible, displayName or the photo: going live stays an admin
 * (KYC) decision. Service areas are replaced atomically.
 */
export async function updateDriverProfileDetailsRepo(
  userId: string,
  input: DriverProfileUpdateInput
): Promise<DriverProfileDetailsDto> {
  const id = await getDriverProfileIdForUser(userId);
  await prisma.$transaction(async (tx) => {
    await tx.driverProfile.update({
      where: { id },
      data: {
        primaryCity: input.primaryCity,
        experienceYears: input.experienceYears,
        languagesSpoken: input.languagesSpoken,
        transmissionExpertise: input.transmissionExpertise,
      },
    });
    await tx.driverServiceArea.deleteMany({ where: { driverProfileId: id } });
    if (input.serviceLocalities.length > 0) {
      await tx.driverServiceArea.createMany({
        data: input.serviceLocalities.map((area) => ({
          driverProfileId: id,
          city: input.primaryCity,
          area,
        })),
        skipDuplicates: true,
      });
    }
  });
  return getDriverProfileDetailsRepo(userId);
}

export type DriverDocState = 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED';

export interface DriverDocumentExpiryAlert {
  documentType: string;
  state: 'EXPIRING_SOON' | 'EXPIRED';
  /** End of the printed expiry day (IST), ISO. */
  expiresAt: string;
}

export interface DriverVisibilityDto {
  /** Exactly the rule customer discovery and booking apply. */
  visible: boolean;
  checks: {
    accountActive: boolean;
    notSuspended: boolean;
    licenceApproved: boolean;
    identityApproved: boolean;
    onboardingApproved: boolean;
    published: boolean;
  };
  /** Best state of each core KYC document (approved beats pending beats rejected). */
  documents: { licence: DriverDocState; identity: DriverDocState };
  /** Documents are approved but the publishing flags are not set (needs the backfill / a re-approval). */
  publishPending: boolean;
  /** Approved documents expiring within 30 days, or expired with no replacement under review. */
  expiryAlerts: DriverDocumentExpiryAlert[];
  profileComplete: boolean;
  hasUpcomingAvailability: boolean;
}

/** Explains, per condition, why a driver is or is not shown to customers. Read-only. */
export async function getDriverVisibilityRepo(userId: string): Promise<DriverVisibilityDto> {
  const id = await getDriverProfileIdForUser(userId);
  const now = new Date();
  // Lazy, throttled and non-throwing: expire overdue documents before computing the answer.
  await maybeSyncDocumentExpiry({ driverProfileId: id }, now);
  const [p, upcoming] = await Promise.all([
    prisma.driverProfile.findUniqueOrThrow({
      where: { id },
      select: {
        onboardingStatus: true,
        isOperationallyEligible: true,
        isPublicVisible: true,
        experienceYears: true,
        languagesSpoken: true,
        transmissionExpertise: true,
        user: { select: { status: true } },
        kycDocuments: { select: { documentType: true, status: true, expiresAt: true } },
      },
    }),
    prisma.driverAvailability.count({
      where: { driverProfileId: id, status: 'AVAILABLE', endAt: { gte: now } },
    }),
  ]);

  // An APPROVED document past its expiry date no longer counts, even before the sweep ran.
  const isLive = (d: (typeof p.kycDocuments)[number]) =>
    d.status === 'APPROVED' && classifyExpiry(d.expiresAt, now) !== 'EXPIRED';
  const approved = (type: string) =>
    p.kycDocuments.some((d) => d.documentType === type && isLive(d));
  const docState = (type: string): DriverDocState => {
    const docs = p.kycDocuments.filter((d) => d.documentType === type);
    if (docs.some(isLive)) return 'APPROVED';
    const states = docs.map((d) => d.status);
    if (states.includes('PENDING')) return 'PENDING';
    if (states.includes('EXPIRED') || states.includes('APPROVED')) return 'EXPIRED';
    if (states.includes('REJECTED')) return 'REJECTED';
    return 'NONE';
  };
  const expiryAlerts: DriverDocumentExpiryAlert[] = [];
  for (const type of new Set(p.kycDocuments.map((d) => d.documentType))) {
    const docs = p.kycDocuments.filter((d) => d.documentType === type);
    if (docs.some((d) => d.status === 'PENDING')) continue; // replacement already under review
    const live = docs.filter((d) => isLive(d) && d.expiresAt);
    if (live.length > 0) {
      // Latest-expiring live document is the one that counts.
      const best = live.reduce((a, b) => (a.expiresAt! >= b.expiresAt! ? a : b));
      if (classifyExpiry(best.expiresAt, now) === 'EXPIRING_SOON') {
        expiryAlerts.push({
          documentType: type,
          state: 'EXPIRING_SOON',
          expiresAt: best.expiresAt!.toISOString(),
        });
      }
      continue;
    }
    if (docs.some(isLive)) continue; // a live document without expiry is current
    const gone = docs.filter(
      (d) =>
        d.expiresAt &&
        (d.status === 'EXPIRED' ||
          (d.status === 'APPROVED' && d.expiresAt.getTime() <= now.getTime()))
    );
    if (gone.length > 0) {
      const latest = gone.reduce((a, b) => (a.expiresAt! >= b.expiresAt! ? a : b));
      expiryAlerts.push({
        documentType: type,
        state: 'EXPIRED',
        expiresAt: latest.expiresAt!.toISOString(),
      });
    }
  }
  const checks = {
    accountActive: p.user.status === 'ACTIVE',
    notSuspended: p.onboardingStatus !== 'SUSPENDED',
    licenceApproved: approved('DRIVING_LICENSE'),
    identityApproved: approved('IDENTITY_PROOF'),
    onboardingApproved: p.onboardingStatus === 'APPROVED',
    published: p.isOperationallyEligible && p.isPublicVisible,
  };
  return {
    visible:
      checks.accountActive && checks.notSuspended && checks.published && p.experienceYears !== null,
    checks,
    documents: { licence: docState('DRIVING_LICENSE'), identity: docState('IDENTITY_PROOF') },
    expiryAlerts,
    publishPending:
      checks.onboardingApproved && checks.accountActive && checks.notSuspended && !checks.published,
    profileComplete:
      p.experienceYears !== null &&
      p.languagesSpoken.length > 0 &&
      p.transmissionExpertise.length > 0,
    hasUpcomingAvailability: upcoming > 0,
  };
}
