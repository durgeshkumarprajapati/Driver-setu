import { z } from 'zod';
import {
  istDateKey,
  parseDateRange,
  RANGE_PRESETS,
} from '@/modules/administration/domain/analytics';
import {
  buildDiscrepanciesCsv,
  buildPayoutsCsv,
  buildSettlementRunCsv,
  buildSettlementDriversCsv,
} from '@/modules/administration/domain/report-csv';
import type { PayoutStatus } from '@/modules/administration/domain/settlement';
import {
  createPayoutRepo,
  getReconciliationReportRepo,
  listPayoutsRepo,
  listSettlementDriversRepo,
  markPayoutFailedRepo,
  markPayoutPaidRepo,
} from '@/modules/administration/infrastructure/settlement-repository';

export {
  createPayoutRepo as createDriverPayout,
  markPayoutPaidRepo as markDriverPayoutPaid,
  markPayoutFailedRepo as markDriverPayoutFailed,
  listSettlementDriversRepo as listSettlementDrivers,
  listPayoutsRepo as listDriverPayouts,
  getReconciliationReportRepo as getReconciliationReport,
};

export const reconciliationQuerySchema = z
  .object({
    preset: z.enum(RANGE_PRESETS).optional(),
    from: z.string().max(10).optional(),
    to: z.string().max(10).optional(),
  })
  .strict();

export const settlementExportQuerySchema = reconciliationQuerySchema
  .extend({ type: z.enum(['settlements', 'payouts', 'discrepancies', 'settlement_run']) })
  .strict();

export async function getReconciliationForQuery(
  query: z.infer<typeof reconciliationQuerySchema>,
  now: Date = new Date()
) {
  return getReconciliationReportRepo(parseDateRange(query, now), now);
}

export async function exportSettlementCsv(
  query: z.infer<typeof settlementExportQuerySchema>,
  now: Date = new Date()
): Promise<{ filename: string; csv: string }> {
  if (query.type === 'settlements') {
    return {
      filename: 'settlements-drivers.csv',
      csv: buildSettlementDriversCsv(await listSettlementDriversRepo()),
    };
  }
  if (query.type === 'settlement_run') {
    return {
      filename: `settlement-run-${istDateKey(now)}.csv`,
      csv: buildSettlementRunCsv(await listSettlementDriversRepo()),
    };
  }
  if (query.type === 'payouts') {
    return {
      filename: 'settlements-payouts.csv',
      csv: buildPayoutsCsv(await listPayoutsRepo({ take: 500 })),
    };
  }
  const report = await getReconciliationForQuery(query, now);
  return {
    filename: `reconciliation-${report.range.from}-to-${report.range.to}.csv`,
    csv: buildDiscrepanciesCsv(report.discrepancies),
  };
}

export type { PayoutStatus };
