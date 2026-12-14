import { AppEnvironment, Prisma } from '@/generated/prisma/client';
import type {
  ReviewKycInput,
  UpdatePricingConfigInput,
} from '@/modules/administration/validation/admin-schema';
import {
  classifyExpiry,
  parseExpiryDate,
  type ExpiryState,
} from '@/modules/driver/domain/document-expiry';
import { maybeSyncDocumentExpiry } from '@/modules/driver/application/document-expiry-service';
import { dispatchNotification } from '@/modules/notifications';
import { prisma, withSerializableRetry } from '@/shared/database/prisma';
import { NotFoundError, ValidationError } from '@/shared/errors';

export interface AdminKycQueueItemDto {
  id: string;
  driverProfileId: string;
  driverName: string;
  primaryCity: string | null;
  onboardingStatus: string;
  documentType: string;
  documentNumberMasked: string;
  storageKey: string;
  /** False for legacy metadata-only rows (storageProvider 'none'): no file to view, re-upload required. */
  hasFile: boolean;
  mimeType: string;
  sizeBytes: number;
  status: string;
  rejectionReason: string | null;
  reviewedAt: string | null;
  /** End of the printed expiry day (IST) as ISO, or null when no expiry is tracked. */
  expiresAt: string | null;
  expiry: ExpiryState;
  createdAt: string;
}

export interface AdminPricingConfigDto {
  cityHourlyBasePaise: number;
  platformCommissionBps: number;
  isDemoData: boolean;
  updatedAt: string | null;
}

const RATE_KEY = 'pricing.demo.city_hourly_base_paise';
const COMMISSION_KEY = 'pricing.demo.platform_commission_bps';

export async function listAdminKycQueueRepo(): Promise<AdminKycQueueItemDto[]> {
  // Keep the queue honest: expire overdue approvals first (throttled, never throws).
  await maybeSyncDocumentExpiry();
  const now = new Date();
  const rows = await prisma.driverKycDocument.findMany({
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    include: {
      driverProfile: {
        select: {
          id: true,
          primaryCity: true,
          onboardingStatus: true,
          displayName: true,
          user: { select: { fullName: true } },
        },
      },
    },
  });

  return rows.map((r) => ({
    id: r.id,
    driverProfileId: r.driverProfileId,
    driverName: r.driverProfile.displayName ?? r.driverProfile.user.fullName,
    primaryCity: r.driverProfile.primaryCity,
    onboardingStatus: r.driverProfile.onboardingStatus,
    documentType: r.documentType,
    documentNumberMasked: r.documentNumberMasked,
    storageKey: r.storageKey,
    hasFile: r.storageProvider !== 'none',
    mimeType: r.mimeType,
    sizeBytes: r.sizeBytes,
    status: r.status,
    rejectionReason: r.rejectionReason,
    reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
    expiresAt: r.expiresAt ? r.expiresAt.toISOString() : null,
    expiry: classifyExpiry(r.expiresAt, now),
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function reviewKycDocumentRepo(
  adminUserId: string,
  documentId: string,
  input: ReviewKycInput
): Promise<AdminKycQueueItemDto> {
  const { dto, driverUserId } = await withSerializableRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const existing = await tx.driverKycDocument.findUnique({
          where: { id: documentId },
          include: {
            driverProfile: {
              select: {
                id: true,
                userId: true,
                primaryCity: true,
                onboardingStatus: true,
                displayName: true,
                user: { select: { fullName: true } },
              },
            },
          },
        });
        if (!existing) {
          throw new NotFoundError('KYC document not found');
        }

        const now = new Date();

        // Admin may correct the expiry date during review; otherwise the stored one must still
        // be in the future for an approval (an already-expired document cannot go live).
        let nextExpiresAt = existing.expiresAt;
        let expiryChanged = false;
        if (input.expiresAt) {
          const parsed = parseExpiryDate(input.expiresAt, now);
          if (!parsed.ok) throw new ValidationError('Expiry date is invalid or in the past');
          expiryChanged = parsed.expiresAt.getTime() !== existing.expiresAt?.getTime();
          nextExpiresAt = parsed.expiresAt;
        }
        if (
          input.decision === 'APPROVED' &&
          nextExpiresAt &&
          nextExpiresAt.getTime() <= now.getTime()
        ) {
          throw new ValidationError(
            'This document has already expired. Correct the expiry date before approving.'
          );
        }

        const updatedDoc = await tx.driverKycDocument.update({
          where: { id: documentId },
          data: {
            status: input.decision,
            rejectionReason: input.decision === 'REJECTED' ? (input.rejectionReason ?? null) : null,
            reviewedByAdminId: adminUserId,
            reviewedAt: now,
            expiresAt: nextExpiresAt,
            ...(expiryChanged ? { expiryReminderSentAt: null } : {}),
          },
        });

        // Evaluate whether both Driving Licence and Identity Proof are approved
        const driverDocs = await tx.driverKycDocument.findMany({
          where: {
            driverProfileId: existing.driverProfileId,
            status: 'APPROVED',
            // An approved document past its expiry date (not yet swept to EXPIRED) never counts.
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          },
          select: { documentType: true },
        });
        const approvedTypes = new Set(driverDocs.map((d) => d.documentType));
        const hasCoreApproval =
          approvedTypes.has('DRIVING_LICENSE') && approvedTypes.has('IDENTITY_PROOF');

        // A document review must never lift an admin suspension.
        const isSuspended = existing.driverProfile.onboardingStatus === 'SUSPENDED';
        const nextOnboardingStatus = isSuspended
          ? 'SUSPENDED'
          : input.decision === 'APPROVED' && hasCoreApproval
            ? 'APPROVED'
            : 'KYC_PENDING';

        // KYC sign-off (Driving Licence + Identity Proof approved) is what makes a driver
        // discoverable and bookable; losing it (e.g. a later rejection) hides them again.
        // Discovery and booking both require isOperationallyEligible && isPublicVisible.
        if (!isSuspended) {
          const goLive = nextOnboardingStatus === 'APPROVED';
          await tx.driverProfile.update({
            where: { id: existing.driverProfileId },
            data: {
              onboardingStatus: nextOnboardingStatus,
              isOperationallyEligible: goLive,
              isPublicVisible: goLive,
            },
          });
        }

        await tx.adminAuditLog.create({
          data: {
            adminUserId,
            action: `KYC_${input.decision}`,
            targetType: 'DriverKycDocument',
            targetId: documentId,
            metadataJson: {
              driverProfileId: existing.driverProfileId,
              documentType: existing.documentType,
              nextOnboardingStatus,
              ...(expiryChanged
                ? {
                    expiresAtFrom: existing.expiresAt?.toISOString() ?? null,
                    expiresAtTo: nextExpiresAt?.toISOString() ?? null,
                  }
                : {}),
            },
          },
        });

        return {
          driverUserId: existing.driverProfile.userId,
          dto: {
            id: updatedDoc.id,
            driverProfileId: existing.driverProfileId,
            driverName: existing.driverProfile.displayName ?? existing.driverProfile.user.fullName,
            primaryCity: existing.driverProfile.primaryCity,
            onboardingStatus: nextOnboardingStatus,
            documentType: updatedDoc.documentType,
            documentNumberMasked: updatedDoc.documentNumberMasked,
            storageKey: updatedDoc.storageKey,
            hasFile: updatedDoc.storageProvider !== 'none',
            mimeType: updatedDoc.mimeType,
            sizeBytes: updatedDoc.sizeBytes,
            status: updatedDoc.status,
            rejectionReason: updatedDoc.rejectionReason,
            reviewedAt: updatedDoc.reviewedAt ? updatedDoc.reviewedAt.toISOString() : null,
            expiresAt: updatedDoc.expiresAt ? updatedDoc.expiresAt.toISOString() : null,
            expiry: classifyExpiry(updatedDoc.expiresAt, now),
            createdAt: updatedDoc.createdAt.toISOString(),
          },
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    )
  );

  await dispatchNotification({
    recipientUserId: driverUserId,
    category: 'KYC',
    eventKey: `kyc.${dto.status.toLowerCase()}`,
    idempotencyKey: `kyc.review:${dto.id}:${dto.status}`,
    titleKey: 'notifications.events.kycReviewedTitle',
    bodyKey: 'notifications.events.kycReviewedBody',
    params: { documentType: dto.documentType, status: dto.status },
    actionUrl: '/driver/kyc',
  });

  return dto;
}

export async function getAdminPricingConfigRepo(): Promise<AdminPricingConfigDto> {
  const [rateSetting, commissionSetting] = await Promise.all([
    prisma.systemSetting.findUnique({ where: { key: RATE_KEY } }),
    prisma.systemSetting.findUnique({ where: { key: COMMISSION_KEY } }),
  ]);

  const cityHourlyBasePaise =
    (rateSetting?.valueJson as { amountPaise?: number } | null)?.amountPaise ?? 29900;
  const platformCommissionBps =
    (commissionSetting?.valueJson as { basisPoints?: number } | null)?.basisPoints ?? 1500;

  return {
    cityHourlyBasePaise,
    platformCommissionBps,
    isDemoData: rateSetting?.isDemoData ?? true,
    updatedAt: rateSetting?.updatedAt ? rateSetting.updatedAt.toISOString() : null,
  };
}

export async function updateAdminPricingConfigRepo(
  adminUserId: string,
  input: UpdatePricingConfigInput
): Promise<AdminPricingConfigDto> {
  await prisma.$transaction(async (tx) => {
    await tx.systemSetting.upsert({
      where: { key: RATE_KEY },
      update: {
        valueJson: {
          amountPaise: input.cityHourlyBasePaise,
          currency: 'INR',
          label: 'Admin-Configured Demo Base Hourly Rate',
        },
        isDemoData: true,
      },
      create: {
        key: RATE_KEY,
        valueJson: {
          amountPaise: input.cityHourlyBasePaise,
          currency: 'INR',
          label: 'Admin-Configured Demo Base Hourly Rate',
        },
        description: 'Admin-configurable base hourly rate in paise.',
        isDemoData: true,
        environment: AppEnvironment.DEMO,
      },
    });

    await tx.systemSetting.upsert({
      where: { key: COMMISSION_KEY },
      update: {
        valueJson: {
          basisPoints: input.platformCommissionBps,
          note: 'Configurable until 5% vs 15% is confirmed',
        },
        isDemoData: true,
      },
      create: {
        key: COMMISSION_KEY,
        valueJson: {
          basisPoints: input.platformCommissionBps,
          note: 'Configurable until 5% vs 15% is confirmed',
        },
        description: 'Admin-configurable platform commission in basis points.',
        isDemoData: true,
        environment: AppEnvironment.DEMO,
      },
    });

    await tx.adminAuditLog.create({
      data: {
        adminUserId,
        action: 'PRICING_CONFIG_UPDATED',
        targetType: 'SystemSetting',
        targetId: RATE_KEY,
        metadataJson: {
          cityHourlyBasePaise: input.cityHourlyBasePaise,
          platformCommissionBps: input.platformCommissionBps,
        },
      },
    });
  });

  return getAdminPricingConfigRepo();
}

export interface UnifiedAuditLogDto {
  id: string;
  source: 'ADMIN' | 'AUTH';
  action: string;
  actorUserId: string | null;
  targetType: string;
  targetId: string;
  outcome: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export async function listUnifiedAuditLogsRepo(
  options: { limit?: number; cursor?: string } = {}
): Promise<{ logs: UnifiedAuditLogDto[]; nextCursor: string | null }> {
  const safeLimit = Math.min(Math.max(1, options.limit ?? 50), 100);
  const cursorDate = options.cursor ? new Date(options.cursor) : null;
  const dateFilter =
    cursorDate && !Number.isNaN(cursorDate.getTime()) ? { lt: cursorDate } : undefined;

  const [adminLogs, authLogs] = await Promise.all([
    prisma.adminAuditLog.findMany({
      where: dateFilter ? { createdAt: dateFilter } : undefined,
      orderBy: { createdAt: 'desc' },
      take: safeLimit + 1,
    }),
    prisma.authAuditLog.findMany({
      where: dateFilter ? { createdAt: dateFilter } : undefined,
      orderBy: { createdAt: 'desc' },
      take: safeLimit + 1,
      select: {
        id: true,
        actorUserId: true,
        targetUserId: true,
        eventType: true,
        outcome: true,
        correlationId: true,
        createdAt: true,
      },
    }),
  ]);

  const combined: UnifiedAuditLogDto[] = [
    ...adminLogs.map((l) => ({
      id: l.id,
      source: 'ADMIN' as const,
      action: l.action,
      actorUserId: l.adminUserId,
      targetType: l.targetType,
      targetId: l.targetId,
      outcome: 'SUCCESS',
      metadata:
        l.metadataJson && typeof l.metadataJson === 'object' && !Array.isArray(l.metadataJson)
          ? (l.metadataJson as Record<string, unknown>)
          : null,
      createdAt: l.createdAt.toISOString(),
    })),
    ...authLogs.map((l) => ({
      id: l.id,
      source: 'AUTH' as const,
      action: l.eventType,
      actorUserId: l.actorUserId,
      targetType: 'User',
      targetId: l.targetUserId ?? 'system',
      outcome: l.outcome,
      metadata: { correlationId: l.correlationId },
      createdAt: l.createdAt.toISOString(),
    })),
  ];

  combined.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const hasMore = combined.length > safeLimit;
  const page = combined.slice(0, safeLimit);
  const nextCursor = hasMore ? (page[page.length - 1]?.createdAt ?? null) : null;
  return { logs: page, nextCursor };
}

export interface AdminManagedUserDto {
  id: string;
  fullName: string;
  email: string | null;
  mobileNumber: string | null;
  status: string;
  roles: string[];
  department: string | null;
  isSuperAdmin: boolean;
  createdAt: string;
}

export async function listAdminManagedUsersRepo(limit = 50): Promise<AdminManagedUserDto[]> {
  const safeLimit = Math.min(Math.max(1, limit), 100);
  const rows = await prisma.user.findMany({
    orderBy: { createdAt: 'desc' },
    take: safeLimit,
    select: {
      id: true,
      fullName: true,
      email: true,
      mobileNumber: true,
      status: true,
      createdAt: true,
      roleAssignments: { select: { role: true } },
      adminProfile: { select: { department: true, isSuperAdmin: true } },
    },
  });

  return rows.map((u) => ({
    id: u.id,
    fullName: u.fullName,
    email: u.email,
    mobileNumber: u.mobileNumber,
    status: u.status,
    roles: u.roleAssignments.map((r) => r.role),
    department: u.adminProfile?.department ?? null,
    isSuperAdmin: u.adminProfile?.isSuperAdmin ?? false,
    createdAt: u.createdAt.toISOString(),
  }));
}

export interface AdminOperationsReconciliationDto {
  capturedPaymentCount: number;
  capturedTotalPaise: number;
  refundedTotalPaise: number;
  originalEarningsCount: number;
  originalEarningsNetPaise: number;
  refundAdjustmentCount: number;
  refundAdjustmentNetPaise: number;
  demoDerivedNetPaise: number;
  commercialPayableNetPaise: number;
  pendingRefundCount: number;
  pendingSettlementCount: number;
  pendingSettlementPaise: number;
  settledPayoutCount: number;
  settledPayoutPaise: number;
  failedPayoutCount: number;
  failedPayoutPaise: number;
  openDisputeCount: number;
  failedNotificationCount: number;
}

export async function getAdminOperationsReconciliationRepo(): Promise<AdminOperationsReconciliationDto> {
  const [
    paymentAgg,
    originalEarningsAgg,
    refundAdjustmentAgg,
    demoDerivedAgg,
    commercialPayableAgg,
    pendingRefundCount,
    pendingSettlementAgg,
    unsettledAdjAgg,
    settledPayoutAgg,
    failedPayoutAgg,
    openDisputeCount,
    failedNotificationCount,
  ] = await Promise.all([
    prisma.payment.aggregate({
      where: { status: { in: ['CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED'] } },
      _count: { _all: true },
      _sum: { amountPaise: true, refundedPaise: true },
    }),
    prisma.driverEarningLedgerEntry.aggregate({
      where: { entryType: 'EARNING' },
      _count: { _all: true },
      _sum: { driverNetPaise: true },
    }),
    prisma.driverEarningLedgerEntry.aggregate({
      where: { entryType: 'REFUND_ADJUSTMENT' },
      _count: { _all: true },
      _sum: { driverNetPaise: true },
    }),
    prisma.driverEarningLedgerEntry.aggregate({
      where: { isDemoDerived: true },
      _sum: { driverNetPaise: true },
    }),
    prisma.driverEarningLedgerEntry.aggregate({
      where: { isDemoDerived: false },
      _sum: { driverNetPaise: true },
    }),
    prisma.refund.count({ where: { status: 'PENDING' } }),
    prisma.driverEarningLedgerEntry.aggregate({
      where: { status: 'PENDING_SETTLEMENT' },
      _count: { _all: true },
      _sum: { driverNetPaise: true },
    }),
    prisma.driverEarningLedgerEntry.aggregate({
      where: { entryType: 'REFUND_ADJUSTMENT', payoutId: null },
      _sum: { driverNetPaise: true },
    }),
    prisma.driverPayout.aggregate({
      where: { status: 'SETTLED' },
      _count: { _all: true },
      _sum: { amountPaise: true },
    }),
    prisma.driverPayout.aggregate({
      where: { status: 'FAILED' },
      _count: { _all: true },
      _sum: { amountPaise: true },
    }),
    prisma.tripDispute.count({ where: { status: { in: ['OPEN', 'UNDER_REVIEW'] } } }),
    prisma.notificationDelivery.count({ where: { status: 'FAILED' } }),
  ]);

  const unsettledNet =
    (pendingSettlementAgg._sum.driverNetPaise ?? 0) + (unsettledAdjAgg._sum.driverNetPaise ?? 0);

  return {
    capturedPaymentCount: paymentAgg._count._all,
    capturedTotalPaise: paymentAgg._sum.amountPaise ?? 0,
    refundedTotalPaise: paymentAgg._sum.refundedPaise ?? 0,
    originalEarningsCount: originalEarningsAgg._count._all,
    originalEarningsNetPaise: originalEarningsAgg._sum.driverNetPaise ?? 0,
    refundAdjustmentCount: refundAdjustmentAgg._count._all,
    refundAdjustmentNetPaise: refundAdjustmentAgg._sum.driverNetPaise ?? 0,
    demoDerivedNetPaise: demoDerivedAgg._sum.driverNetPaise ?? 0,
    commercialPayableNetPaise: commercialPayableAgg._sum.driverNetPaise ?? 0,
    pendingRefundCount,
    pendingSettlementCount: pendingSettlementAgg._count._all,
    pendingSettlementPaise: Math.max(0, unsettledNet),
    settledPayoutCount: settledPayoutAgg._count._all,
    settledPayoutPaise: settledPayoutAgg._sum.amountPaise ?? 0,
    failedPayoutCount: failedPayoutAgg._count._all,
    failedPayoutPaise: failedPayoutAgg._sum.amountPaise ?? 0,
    openDisputeCount,
    failedNotificationCount,
  };
}
