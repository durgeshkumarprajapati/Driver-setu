# Payout workflow (cash-commission recovery, cancellation fees, payout account)

Owner DECISION 1: platform commission on cash trips is netted against the driver's next online payout.

## Payout formula
```
onlineNet   = sum(driverNetPaise) of unbatched EARNING rows + refund adjustments (negative)   [UNPAID/BATCHABLE ledger rows]
feeNet      = sum(driverNetPaise) of BookingCancellationFee rows PENDING_SETTLEMENT with payoutId = null (REVERSED excluded)
available   = onlineNet + feeNet
recovered   = whole CASH_COLLECTED entries with cashDuesRecoveredAt = null, oldest first (createdAt, id),
              taken only while the running total of commissionPaise <= available; stops at the first entry that does not fit
amountPaise = available - recovered         (stored with DriverPayout.cashDuesRecoveredPaise = recovered)
```
- `amountPaise <= 0` (or nothing to batch) -> 409 "Nothing to pay"; nothing is written, so dues stay outstanding.
  A balance that exactly equals the dues therefore yields 409 until more earnings arrive.
- `isDemoDerived` is NOT used as a filter: existing code (statement, driver earnings, admin list) counts all CASH_COLLECTED rows,
  and the payout follows that. Only the analytics page filters by it (include-demo toggle), unchanged.
- mark-failed undoes recovery (clears `cashDuesRecoveredAt`/`cashDuesPayoutId`, sets `cashDuesRecoveredPaise = 0`) and unlinks
  entries and fees in the same transaction. mark-paid settles linked entries and fees (fees PENDING_SETTLEMENT -> SETTLED) and keeps the recovery.
- Creating a payout requires a DriverPayoutAccount (409 otherwise).

## Payout account
- Stored in `DriverPayoutAccount`; account number encrypted with AES-256-GCM (`src/shared/security/field-encryption.ts`),
  key = HKDF-SHA256(SESSION_SECRET, info `payout-account-v1`). **Rotating SESSION_SECRET makes stored account numbers
  undecryptable**; drivers must re-enter them (reveal answers 500 with a clear message). Plan a re-encryption step before any rotation.
- Drivers and every list API only get holder, last 4, IFSC, UPI. Admins reveal the full details through
  `POST /api/admin/settlements/drivers/[driverProfileId]/payout-account/reveal` (audited as `PAYOUT_ACCOUNT_REVEALED`, rate limited, no-store).
- No per-user audit table exists, so a change of account notifies the driver ("Payout details updated").

## Bulk run
`GET /api/admin/settlements/bulk` previews; `POST` with `{confirm:true, driverProfileIds}` creates payouts with key
`bulk-<IST yyyy-mm-dd>-<driverProfileId>`. Re-running the same IST day replays the existing payout, including one that was
marked failed the same day (create that driver individually, with a new key, from the drivers table).

## Not built (needs owner decisions / accounts)
Automatic transfers through RazorpayX (needs a RazorpayX account, bank-account verification and the tax decision OBD-03).
`DriverPayout.providerName` ('manual' today) and `providerPayoutId` are ready for it; transfers stay manual with a UTR entered on mark-paid.
