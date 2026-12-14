# DriverSetu — Phase 12 Financial Integrity Audit

## 1. Ledger Immutability & Append-Only Refund Adjustments
- **Schema (`prisma/schema.prisma`):**
  - Added `DriverEarningEntryType` (`EARNING`, `REFUND_ADJUSTMENT`).
  - Dropped `@unique` on `DriverEarningLedgerEntry.tripId` and `DriverEarningLedgerEntry.paymentId`, replacing with a PostgreSQL partial unique index `"DriverEarningLedgerEntry_one_earning_per_payment"` on `("paymentId") WHERE "entryType" = 'EARNING'` in migration `20261127114500_phase12_ledger_immutability_and_refund_adjustments`.
  - Added `refundId String? @unique`, `parentEntryId String?`, `isDemoDerived Boolean @default(true)`, and `pricingSettingKey String @default("pricing.demo.platform_commission_bps")`.
- **Refund Adjustment (`recordRefundAdjustmentInTx` in `src/modules/driver/infrastructure/driver-earnings-repository.ts`):**
  - Called inside `initiateRefundRepo` (`src/modules/payment/infrastructure/payment-repository.ts`) within the same `Serializable` transaction.
  - Idempotent on `refundId` and proportional to `refundAmountPaise` using the original `commissionBpsSnapshot`.
  - Original `EARNING` row is never mutated or deleted.

## 2. Demo-Derived vs. Commercial Separation & Open Business Decisions
- Every `EARNING` row snapshots `isDemoDerived` (`true` unless `pricing.commercial.platform_commission_bps` is explicitly approved) and `pricingSettingKey`.
- `OBD-01`, `OBD-02`, `OBD-03`, and `OBD-09` remain unresolved: no live payouts, no GST/TDS withholding, and no bank account/IFSC/UPI/PAN collection are implemented.

## 3. Persisted Reconciliation Buckets (`getAdminOperationsReconciliationRepo`)
Distinguishes:
1. Captured payments (`capturedPaymentCount`, `capturedTotalPaise`)
2. Refunded total (`refundedTotalPaise`)
3. Original earnings (`originalEarningsCount`, `originalEarningsNetPaise`)
4. Refund adjustments (`refundAdjustmentCount`, `refundAdjustmentNetPaise`)
5. Demo-derived net (`demoDerivedNetPaise`)
6. Commercial payable net (`commercialPayableNetPaise`)
7. Pending settlement (`pendingSettlementCount`, `pendingSettlementPaise`)
8. Settled payouts (`settledPayoutCount`, `settledPayoutPaise`)
9. Failed payouts (`failedPayoutCount`, `failedPayoutPaise`)

## 4. Verification
Verified in PostgreSQL integration test `tests/integration/phase12-earnings-reconciliation.test.ts` (capture idempotency, driver isolation, partial refund `REFUND_ADJUSTMENT`, duplicate refund idempotency, and reconciliation totals).
