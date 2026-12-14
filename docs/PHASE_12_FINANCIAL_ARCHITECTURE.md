# DriverSetu — Phase 12 Financial Architecture

## 1. Financial Separation & Ledger Integrity
DriverSetu enforces strict separation between:
1. **Customer Payment Collection (`Payment`):** Razorpay order, capture, and refund tracking in integer paise.
2. **Driver Earning Ledger (`DriverEarningLedgerEntry`):** Immutable pre-tax earning records created atomically inside `Serializable` capture transactions (`verifyCustomerPaymentRepo` and `processPaymentWebhookRepo`) via `recordDriverEarningLedgerInTx`.
3. **Driver Payouts & Settlement (`DriverPayout`):** Settlement batch/payout foundation with unique `payoutRef` and `idempotencyKey`.

## 2. Integer-Paise & Snapshot Rules
- Every monetary column (`grossAmountPaise`, `commissionPaise`, `driverNetPaise`, `amountPaise`) is stored as an `Int` in paise.
- `commissionBpsSnapshot` records the exact `SystemSetting` (`pricing.demo.platform_commission_bps`) value at capture time so subsequent admin rate edits never alter historical earnings.
- `paymentId @unique` prevents duplicate ledger entries on webhook replays or repeated verify calls.
- **No GST/TDS Deductions:** Per `OBD-03`, GST and TDS are excluded until confirmed by an Indian Chartered Accountant.
- **No Plaintext Bank Credentials:** Bank/UPI payout credentials are not stored in Phase 12 pending payout provider tokenization and `OBD-03` sign-off.
