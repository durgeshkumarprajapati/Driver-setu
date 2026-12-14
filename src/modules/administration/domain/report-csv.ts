import { buildCsv } from '@/modules/administration/domain/csv';
import type {
  AnalyticsDeltas,
  AnalyticsKpis,
  DailyPoint,
} from '@/modules/administration/domain/analytics';
import type { Discrepancy } from '@/modules/administration/domain/settlement';

export function buildAnalyticsCsv(report: {
  range: { from: string; to: string };
  previousRange: { from: string; to: string };
  includeDemo: boolean;
  kpis: AnalyticsKpis;
  previous: AnalyticsKpis;
  deltas: Partial<AnalyticsDeltas>;
  snapshot: { pendingSettlementLiabilityPaise: number; cashCommissionDuePaise: number };
  daily: readonly DailyPoint[];
}): string {
  const k = report.kpis;
  const p = report.previous;
  const d = report.deltas as Record<string, number | null | undefined>;
  const metric = (label: string, key: keyof AnalyticsKpis) => [label, k[key], p[key], d[key] ?? ''];
  return buildCsv([
    ['Report', 'DriverSetu business analytics'],
    ['From', report.range.from],
    ['To', report.range.to],
    ['Previous period', `${report.previousRange.from} to ${report.previousRange.to}`],
    ['Include demo data', report.includeDemo],
    [],
    ['metric', 'current', 'previous', 'delta_percent'],
    metric('bookings_requested', 'bookingsRequested'),
    metric('bookings_accepted', 'bookingsAccepted'),
    metric('bookings_completed', 'bookingsCompleted'),
    metric('bookings_cancelled', 'bookingsCancelled'),
    metric('bookings_rejected', 'bookingsRejected'),
    [
      'completion_rate_percent',
      k.completionRate === null ? '' : Math.round(k.completionRate * 1000) / 10,
      p.completionRate === null ? '' : Math.round(p.completionRate * 1000) / 10,
      '',
    ],
    metric('gmv_paise', 'gmvPaise'),
    metric('refunds_paise', 'refundsPaise'),
    metric('refunds_count', 'refundsCount'),
    metric('platform_commission_paise', 'commissionPaise'),
    metric('driver_net_payable_paise', 'driverNetPayablePaise'),
    metric('cash_paise', 'cashPaise'),
    metric('cash_trips', 'cashTrips'),
    metric('online_paise', 'onlinePaise'),
    metric('online_trips', 'onlineTrips'),
    metric('average_fare_paise', 'averageFarePaise'),
    metric('new_customers', 'newCustomers'),
    metric('new_drivers', 'newDrivers'),
    metric('active_drivers', 'activeDrivers'),
    metric('prepay_paid', 'prepayPaid'),
    metric('prepay_refunded', 'prepayRefunded'),
    metric('prepay_expired_unpaid', 'prepayExpired'),
    ['pending_settlement_liability_paise', report.snapshot.pendingSettlementLiabilityPaise, '', ''],
    ['cash_commission_due_paise', report.snapshot.cashCommissionDuePaise, '', ''],
    [],
    ['date', 'bookings', 'completed', 'gmv_paise', 'commission_paise'],
    ...report.daily.map((x) => [x.date, x.bookings, x.completed, x.gmvPaise, x.commissionPaise]),
  ]);
}

export function buildSettlementDriversCsv(
  rows: readonly {
    driverProfileId: string;
    name: string;
    mobile: string | null;
    pendingNetPaise: number;
    pendingEntryCount: number;
    oldestPendingAt: string | null;
    cashCommissionDuePaise: number;
    openPayout: { payoutRef: string; status: string } | null;
  }[]
): string {
  return buildCsv([
    [
      'driver_profile_id',
      'driver_name',
      'mobile',
      'pending_net_paise',
      'pending_entries',
      'oldest_pending_at',
      'cash_commission_due_paise',
      'open_payout_ref',
      'open_payout_status',
    ],
    ...rows.map((r) => [
      r.driverProfileId,
      r.name,
      r.mobile,
      r.pendingNetPaise,
      r.pendingEntryCount,
      r.oldestPendingAt,
      r.cashCommissionDuePaise,
      r.openPayout?.payoutRef ?? '',
      r.openPayout?.status ?? '',
    ]),
  ]);
}

/**
 * Settlement run: what a payout run would transfer per driver. Bank details are deliberately NOT in
 * this file (a spreadsheet is the wrong place for them): only the last 4 digits identify the account.
 */
export function buildSettlementRunCsv(
  rows: readonly {
    driverProfileId: string;
    name: string;
    mobile: string | null;
    pendingNetPaise: number;
    feeNetPaise: number;
    cashDuesRecoveredPreviewPaise: number;
    cashCommissionDuePaise: number;
    payoutPreviewPaise: number;
    hasPayoutAccount: boolean;
    accountLast4: string | null;
    openPayout: { payoutRef: string; status: string } | null;
  }[]
): string {
  return buildCsv([
    [
      'driver_profile_id',
      'driver_name',
      'mobile',
      'online_net_paise',
      'cancellation_fees_paise',
      'cash_dues_recovered_paise',
      'cash_dues_outstanding_paise',
      'final_payout_paise',
      'account_on_file',
      'account_last4',
      'open_payout_ref',
    ],
    ...rows
      .filter((r) => r.pendingNetPaise !== 0 || r.feeNetPaise !== 0)
      .map((r) => [
        r.driverProfileId,
        r.name,
        r.mobile,
        r.pendingNetPaise,
        r.feeNetPaise,
        r.cashDuesRecoveredPreviewPaise,
        r.cashCommissionDuePaise,
        r.payoutPreviewPaise,
        r.hasPayoutAccount,
        r.accountLast4 ?? '',
        r.openPayout?.payoutRef ?? '',
      ]),
  ]);
}

export function buildPayoutsCsv(
  rows: readonly {
    payoutRef: string;
    driverProfileId: string;
    driverName: string;
    amountPaise: number;
    status: string;
    providerName: string;
    manualReference: string | null;
    notes: string | null;
    failureReason: string | null;
    entryCount: number;
    feeEntryCount?: number;
    cashDuesRecoveredPaise?: number;
    createdAt: string;
    settledAt: string | null;
  }[]
): string {
  return buildCsv([
    [
      'payout_ref',
      'driver_profile_id',
      'driver_name',
      'amount_paise',
      'status',
      'provider',
      'bank_reference',
      'notes',
      'failure_reason',
      'entries',
      'created_at',
      'settled_at',
      'cancellation_fee_entries',
      'cash_dues_recovered_paise',
    ],
    ...rows.map((r) => [
      r.payoutRef,
      r.driverProfileId,
      r.driverName,
      r.amountPaise,
      r.status,
      r.providerName,
      r.manualReference,
      r.notes,
      r.failureReason,
      r.entryCount,
      r.createdAt,
      r.settledAt,
      r.feeEntryCount ?? 0,
      r.cashDuesRecoveredPaise ?? 0,
    ]),
  ]);
}

export function buildDiscrepanciesCsv(items: readonly Discrepancy[]): string {
  return buildCsv([
    [
      'type',
      'booking_ref',
      'payment_id',
      'payment_ref',
      'entry_id',
      'refund_id',
      'prepayment_id',
      'payout_id',
      'payout_ref',
      'expected_paise',
      'actual_paise',
    ],
    ...items.map((i) => [
      i.type,
      i.refs.bookingRef,
      i.refs.paymentId,
      i.refs.paymentRef,
      i.refs.entryId,
      i.refs.refundId,
      i.refs.prepaymentId,
      i.refs.payoutId,
      i.refs.payoutRef,
      i.expectedPaise,
      i.actualPaise,
    ]),
  ]);
}
