import { buildCsv } from '@/modules/administration/domain/csv';
import { parseDateRange, type DateRange } from '@/modules/administration/domain/analytics';
import { z } from 'zod';
import { ValidationError } from '@/shared/errors';

export const STATEMENT_PRESETS = ['this_month', 'last_month', 'custom'] as const;

export const statementQuerySchema = z
  .object({
    period: z.enum(STATEMENT_PRESETS).optional(),
    from: z.string().max(10).optional(),
    to: z.string().max(10).optional(),
  })
  .strict();

/** Statement periods: this month, last month, or a custom IST date range (max 366 days). */
export function parseStatementRange(
  input: { preset?: string | null; from?: string | null; to?: string | null },
  now: Date = new Date()
): DateRange {
  const preset = input.preset ?? 'this_month';
  if (!(STATEMENT_PRESETS as readonly string[]).includes(preset)) {
    throw new ValidationError('Unknown statement period');
  }
  return parseDateRange({ ...input, preset }, now);
}

export interface StatementAmountRow {
  entryType: 'EARNING' | 'REFUND_ADJUSTMENT';
  status: 'PENDING_SETTLEMENT' | 'SETTLED' | 'ADJUSTED' | 'CASH_COLLECTED';
  grossAmountPaise: number;
  commissionPaise: number;
  driverNetPaise: number;
}

export interface StatementTotals {
  /** Gross fare of earned trips (online and cash). */
  grossPaise: number;
  /** Platform commission on those trips. */
  commissionPaise: number;
  /** Driver net on online trips, before refund adjustments. */
  netOnlinePaise: number;
  /** Fares the driver collected in cash. */
  cashCollectedPaise: number;
  /** Commission on cash trips that the driver owes the platform. */
  cashCommissionDuePaise: number;
  /** Negative: net amount taken back because of customer refunds. */
  refundAdjustmentsPaise: number;
}

/** Sums statement figures from ledger rows (or grouped aggregates of them). Pure; integer paise. */
export function computeStatementTotals(rows: readonly StatementAmountRow[]): StatementTotals {
  const totals: StatementTotals = {
    grossPaise: 0,
    commissionPaise: 0,
    netOnlinePaise: 0,
    cashCollectedPaise: 0,
    cashCommissionDuePaise: 0,
    refundAdjustmentsPaise: 0,
  };
  for (const r of rows) {
    if (r.entryType === 'REFUND_ADJUSTMENT') {
      totals.refundAdjustmentsPaise += r.driverNetPaise;
      continue;
    }
    totals.grossPaise += r.grossAmountPaise;
    totals.commissionPaise += r.commissionPaise;
    if (r.status === 'CASH_COLLECTED') {
      totals.cashCollectedPaise += r.grossAmountPaise;
      totals.cashCommissionDuePaise += r.commissionPaise;
    } else {
      totals.netOnlinePaise += r.driverNetPaise;
    }
  }
  return totals;
}

export interface StatementCsvInput {
  range: { from: string; to: string };
  totals: StatementTotals & {
    pendingSettlementPaise: number;
    settledInPeriodPaise: number;
    feeEarningsPaise?: number;
    cashDuesOutstandingPaise?: number;
    cashDuesRecoveredInPeriodPaise?: number;
  };
  fees?: readonly {
    createdAt: string;
    bookingRef: string;
    kind: string;
    feePaise: number;
    commissionPaise: number;
    driverNetPaise: number;
    status: string;
  }[];
  entries: readonly {
    tripDate: string;
    bookingRef: string;
    paymentMethod: string;
    entryType: string;
    grossAmountPaise: number;
    commissionPaise: number;
    driverNetPaise: number;
    status: string;
  }[];
  payouts: readonly {
    payoutRef: string;
    amountPaise: number;
    status: string;
    settledAt: string | null;
    manualReference: string | null;
    cashDuesRecoveredPaise?: number;
  }[];
}

export function buildStatementCsv(s: StatementCsvInput): string {
  return buildCsv([
    ['Driver statement'],
    ['From', s.range.from],
    ['To', s.range.to],
    [],
    ['total', 'paise'],
    ['gross', s.totals.grossPaise],
    ['platform_commission', s.totals.commissionPaise],
    ['driver_net_online', s.totals.netOnlinePaise],
    ['cash_collected', s.totals.cashCollectedPaise],
    ['cash_commission_due', s.totals.cashCommissionDuePaise],
    ['refund_adjustments', s.totals.refundAdjustmentsPaise],
    ['pending_settlement', s.totals.pendingSettlementPaise],
    ['settled_in_period', s.totals.settledInPeriodPaise],
    ['cancellation_fee_earnings', s.totals.feeEarningsPaise ?? 0],
    ['cash_dues_outstanding', s.totals.cashDuesOutstandingPaise ?? 0],
    ['cash_dues_recovered_in_period', s.totals.cashDuesRecoveredInPeriodPaise ?? 0],
    [],
    [
      'trip_date',
      'booking_ref',
      'payment_method',
      'entry_type',
      'gross_paise',
      'commission_paise',
      'net_paise',
      'status',
    ],
    ...s.entries.map((e) => [
      e.tripDate,
      e.bookingRef,
      e.paymentMethod,
      e.entryType,
      e.grossAmountPaise,
      e.commissionPaise,
      e.driverNetPaise,
      e.status,
    ]),
    [],
    ['fee_date', 'booking_ref', 'fee_kind', 'fee_paise', 'commission_paise', 'net_paise', 'status'],
    ...(s.fees ?? []).map((f) => [
      f.createdAt,
      f.bookingRef,
      f.kind,
      f.feePaise,
      f.commissionPaise,
      f.driverNetPaise,
      f.status,
    ]),
    [],
    ['payout_ref', 'amount_paise', 'status', 'settled_at', 'bank_reference', 'cash_dues_recovered'],
    ...s.payouts.map((p) => [
      p.payoutRef,
      p.amountPaise,
      p.status,
      p.settledAt,
      p.manualReference,
      // omitted for callers that predate cash-dues recovery
      ...(p.cashDuesRecoveredPaise === undefined ? [] : [p.cashDuesRecoveredPaise]),
    ]),
  ]);
}
