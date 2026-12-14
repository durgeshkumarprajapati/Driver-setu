import { istDateKey } from '@/modules/administration/domain/analytics';
import {
  createPayoutRepo,
  listSettlementDriversRepo,
  type SettlementDriverRowDto,
} from '@/modules/administration/infrastructure/settlement-repository';
import { bulkPayoutIdempotencyKey } from '@/modules/payout-workflow/domain/payout-calc';
import { prisma } from '@/shared/database/prisma';
import { AppError } from '@/shared/errors';
import { logger } from '@/shared/logger';

export interface BulkPreviewDto {
  /** IST calendar day used in the idempotency keys. */
  runDate: string;
  rows: (SettlementDriverRowDto & { eligible: boolean })[];
  totals: {
    eligibleCount: number;
    onlineNetPaise: number;
    feeNetPaise: number;
    cashDuesRecoveredPaise: number;
    payoutPaise: number;
  };
}

/** Drivers with an unpaid balance (online earnings or cancellation fees), with the amount a payout would transfer. */
export async function previewBulkPayouts(now: Date = new Date()): Promise<BulkPreviewDto> {
  const all = await listSettlementDriversRepo();
  const rows = all
    .filter(
      (r) => r.pendingNetPaise + r.feeNetPaise !== 0 || r.pendingEntryCount + r.feeEntryCount > 0
    )
    .map((r) => ({ ...r, eligible: r.hasPayoutAccount && r.payoutPreviewPaise > 0 }));
  const eligible = rows.filter((r) => r.eligible);
  return {
    runDate: istDateKey(now),
    rows,
    totals: {
      eligibleCount: eligible.length,
      onlineNetPaise: eligible.reduce((a, r) => a + r.pendingNetPaise, 0),
      feeNetPaise: eligible.reduce((a, r) => a + r.feeNetPaise, 0),
      cashDuesRecoveredPaise: eligible.reduce((a, r) => a + r.cashDuesRecoveredPreviewPaise, 0),
      payoutPaise: eligible.reduce((a, r) => a + r.payoutPreviewPaise, 0),
    },
  };
}

export type BulkItemStatus = 'created' | 'already_created' | 'skipped' | 'error';

export interface BulkRunItemDto {
  driverProfileId: string;
  status: BulkItemStatus;
  payoutRef?: string;
  amountPaise?: number;
  message?: string;
}

export interface BulkRunResultDto {
  runDate: string;
  items: BulkRunItemDto[];
  createdCount: number;
  totalPaise: number;
}

/**
 * Creates one payout per selected driver through the normal idempotent create. The key is
 * `bulk-<IST date>-<driverProfileId>`, so running the bulk action again the same day replays the
 * existing payout instead of paying twice (even if the first attempt's HTTP response was lost).
 * Drivers are processed one after another; one failing driver never blocks the others.
 */
export async function runBulkPayouts(
  adminUserId: string,
  driverProfileIds: readonly string[],
  now: Date = new Date()
): Promise<BulkRunResultDto> {
  const runDate = istDateKey(now);
  const items: BulkRunItemDto[] = [];
  for (const driverProfileId of [...new Set(driverProfileIds)]) {
    try {
      const { payout, replayed } = await createPayoutRepo(adminUserId, {
        driverProfileId,
        idempotencyKey: bulkPayoutIdempotencyKey(runDate, driverProfileId),
      });
      items.push({
        driverProfileId,
        status: replayed ? 'already_created' : 'created',
        payoutRef: payout.payoutRef,
        amountPaise: payout.amountPaise,
      });
    } catch (err) {
      if (err instanceof AppError) {
        items.push({ driverProfileId, status: 'skipped', message: err.message });
      } else {
        logger.error('Bulk payout failed for a driver', {
          driverProfileId,
          error: err instanceof Error ? err.message : String(err),
        });
        items.push({ driverProfileId, status: 'error' });
      }
    }
  }
  const created = items.filter((i) => i.status === 'created');
  const totalPaise = created.reduce((a, i) => a + (i.amountPaise ?? 0), 0);
  await prisma.adminAuditLog.create({
    data: {
      adminUserId,
      action: 'SETTLEMENT_BULK_RUN',
      targetType: 'SETTLEMENT_RUN',
      targetId: runDate,
      metadataJson: {
        requestedCount: items.length,
        createdCount: created.length,
        alreadyCreatedCount: items.filter((i) => i.status === 'already_created').length,
        skippedCount: items.filter((i) => i.status === 'skipped' || i.status === 'error').length,
        totalPaise,
      },
    },
  });
  return { runDate, items, createdCount: created.length, totalPaise };
}
