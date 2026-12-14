import type { KycDocumentType } from '@/generated/prisma/client';
import {
  EXPIRING_SOON_DAYS,
  FINAL_REMINDER_DAYS,
  classifyExpiry,
  daysUntilExpiry,
  formatExpiryDate,
  isCoreExpiryType,
  istDateKey,
} from '@/modules/driver/domain/document-expiry';
import { dispatchNotification } from '@/modules/notifications';
import { prisma } from '@/shared/database/prisma';
import { logger } from '@/shared/logger';

export interface DocumentExpirySyncResult {
  /** Documents moved APPROVED -> EXPIRED by this run. */
  expired: number;
  /** Drivers hidden from discovery because a core document expired in this run. */
  driversDeactivated: number;
  /** "Expiring within 30 days" reminders sent (once per document). */
  reminders: number;
  /** "Expires within 7 days" final reminders sent (once per document + expiry date). */
  finalReminders: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

const DOC_LABEL: Record<KycDocumentType, string> = {
  DRIVING_LICENSE: 'Driving Licence',
  IDENTITY_PROOF: 'Identity Proof',
  ADDRESS_PROOF: 'Address Proof',
  POLICE_CLEARANCE: 'Police Clearance',
};

export interface SyncScope {
  driverProfileId?: string;
}

/**
 * Applies document expiry. Idempotent and safe to run concurrently: every state change is a
 * conditional update (only the run that actually flips a row proceeds to side effects) and every
 * notification carries a per-document idempotency key.
 */
export async function syncDocumentExpiryRepo(
  now: Date,
  scope: SyncScope = {}
): Promise<DocumentExpirySyncResult> {
  const result: DocumentExpirySyncResult = {
    expired: 0,
    driversDeactivated: 0,
    reminders: 0,
    finalReminders: 0,
  };
  const scopeWhere = scope.driverProfileId ? { driverProfileId: scope.driverProfileId } : {};

  // (a) APPROVED and past expiry -> EXPIRED
  const due = await prisma.driverKycDocument.findMany({
    where: { ...scopeWhere, status: 'APPROVED', expiresAt: { lte: now } },
    select: {
      id: true,
      documentType: true,
      expiresAt: true,
      driverProfileId: true,
      driverProfile: { select: { userId: true } },
    },
  });

  const deactivated = new Set<string>();
  for (const doc of due) {
    // Only the run that wins this conditional update continues (concurrency safe).
    const flipped = await prisma.driverKycDocument.updateMany({
      where: { id: doc.id, status: 'APPROVED', expiresAt: { lte: now } },
      data: { status: 'EXPIRED' },
    });
    if (flipped.count !== 1) continue;
    result.expired += 1;

    if (isCoreExpiryType(doc.documentType)) {
      // Existing accepted bookings stay; the driver just stops being discoverable / bookable.
      await prisma.driverProfile.update({
        where: { id: doc.driverProfileId },
        data: { isOperationallyEligible: false, isPublicVisible: false },
      });
      deactivated.add(doc.driverProfileId);
    }

    await dispatchNotification({
      recipientUserId: doc.driverProfile.userId,
      category: 'KYC',
      eventKey: 'kyc.document_expired',
      idempotencyKey: `kyc.expired:${doc.id}`,
      titleKey: 'notifications.events.docExpiredTitle',
      bodyKey: 'notifications.events.docExpiredBody',
      params: {
        documentType: DOC_LABEL[doc.documentType],
        expiryDate: formatExpiryDate(doc.expiresAt!),
      },
      actionUrl: '/driver/kyc',
      requestedChannels: ['PUSH'],
    });
  }
  result.driversDeactivated = deactivated.size;

  // (b) Reminders for APPROVED documents still valid but within the warning window
  const horizon = new Date(now.getTime() + (EXPIRING_SOON_DAYS + 2) * DAY_MS);
  const upcoming = await prisma.driverKycDocument.findMany({
    where: {
      ...scopeWhere,
      status: 'APPROVED',
      expiresAt: { gt: now, lte: horizon },
    },
    select: {
      id: true,
      documentType: true,
      expiresAt: true,
      expiryReminderSentAt: true,
      driverProfile: { select: { userId: true } },
    },
  });

  for (const doc of upcoming) {
    const expiresAt = doc.expiresAt!;
    if (classifyExpiry(expiresAt, now) !== 'EXPIRING_SOON') continue;
    const days = daysUntilExpiry(expiresAt, now);
    const params = {
      documentType: DOC_LABEL[doc.documentType],
      expiryDate: formatExpiryDate(expiresAt),
      daysLeft: days,
    };
    const dateKey = istDateKey(expiresAt);

    if (doc.expiryReminderSentAt === null) {
      const claimed = await prisma.driverKycDocument.updateMany({
        where: { id: doc.id, expiryReminderSentAt: null, status: 'APPROVED' },
        data: { expiryReminderSentAt: now },
      });
      if (claimed.count === 1) {
        const sent = await dispatchNotification({
          recipientUserId: doc.driverProfile.userId,
          category: 'KYC',
          eventKey: 'kyc.document_expiring',
          idempotencyKey: `kyc.expiring:${doc.id}:${dateKey}`,
          titleKey: 'notifications.events.docExpiringTitle',
          bodyKey: 'notifications.events.docExpiringBody',
          params,
          actionUrl: '/driver/kyc',
          requestedChannels: ['PUSH'],
        });
        if (sent) {
          result.reminders += 1;
        } else {
          // Dispatch failed: release the claim so the next run retries.
          await prisma.driverKycDocument.updateMany({
            where: { id: doc.id },
            data: { expiryReminderSentAt: null },
          });
        }
      }
    }

    // Optional second reminder at <= 7 days. No extra column: the notification idempotency key
    // (document id + expiry date) makes repeated runs no-ops.
    if (days <= FINAL_REMINDER_DAYS) {
      const key = `kyc.expiring7:${doc.id}:${dateKey}`;
      const exists = await prisma.notification.findUnique({
        where: { idempotencyKey: key },
        select: { id: true },
      });
      if (!exists) {
        const sent = await dispatchNotification({
          recipientUserId: doc.driverProfile.userId,
          category: 'KYC',
          eventKey: 'kyc.document_expiring_final',
          idempotencyKey: key,
          titleKey: 'notifications.events.docExpiringFinalTitle',
          bodyKey: 'notifications.events.docExpiringFinalBody',
          params,
          actionUrl: '/driver/kyc',
          requestedChannels: ['PUSH'],
        });
        if (sent) result.finalReminders += 1;
      }
    }
  }

  if (result.expired || result.reminders || result.finalReminders) {
    logger.info('KYC document expiry sync', { ...result });
  }
  return result;
}
