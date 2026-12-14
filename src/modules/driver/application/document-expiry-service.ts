import {
  syncDocumentExpiryRepo,
  type DocumentExpirySyncResult,
  type SyncScope,
} from '@/modules/driver/infrastructure/document-expiry-repository';
import { logger } from '@/shared/logger';

export type { DocumentExpirySyncResult };

/** Expires approved documents past their date and sends one-off reminders. Idempotent. */
export function syncDriverDocumentExpiry(
  now: Date = new Date(),
  scope: SyncScope = {}
): Promise<DocumentExpirySyncResult> {
  return syncDocumentExpiryRepo(now, scope);
}

const THROTTLE_MS = 5 * 60_000;
const lastRun = new Map<string, number>();

/** Test helper. */
export function resetDocumentExpiryThrottle(): void {
  lastRun.clear();
}

/**
 * Cheap lazy trigger for page loads (driver dashboard, admin KYC queue): at most one run per
 * scope per 5 minutes per server instance; never throws. The daily cron is the guarantee.
 */
export async function maybeSyncDocumentExpiry(
  scope: SyncScope = {},
  now: Date = new Date()
): Promise<void> {
  const key = scope.driverProfileId ?? '*';
  const prev = lastRun.get(key);
  if (prev !== undefined && now.getTime() - prev < THROTTLE_MS) return;
  lastRun.set(key, now.getTime());
  if (lastRun.size > 5000) lastRun.clear();
  try {
    await syncDocumentExpiryRepo(now, scope);
  } catch (err) {
    lastRun.delete(key);
    logger.warn('Lazy document expiry sync failed', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
  }
}
