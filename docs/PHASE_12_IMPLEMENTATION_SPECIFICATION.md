# DriverSetu — Phase 12 Implementation Specification & Pre-Implementation Audit

**Phase:** Phase 12 — Commercial Operations, Driver Earnings & Production Integrations  
**Status:** Specification Ready — **Awaiting Approval Before Implementation**  
**Date:** 2026-11-27

---

## 1. Initial Repository Audit Findings
- **Completed Phases 0–11:** Verified intact (`23/23` Vitest files / `73` tests, `31/31` Playwright E2E tests, `next build` 377 static pages).
- **Existing Financial Infrastructure:**
  - `Payment`, `PaymentIdempotencyKey`, `PaymentWebhookEvent`, `Refund`, `PaymentAuditEvent` (`prisma/schema.prisma`, `src/modules/payment/`).
  - `OfferCoupon` & `CouponRedemption` (`src/modules/offers/`).
  - `SystemSetting` (`pricing.demo.city_hourly_base_paise`, `pricing.demo.platform_commission_bps`), `AdminAuditLog`, and `calculateFareCommissionBreakdownPaise` (`src/modules/payment/domain/fare-calculator.ts`).
- **Existing Production Adapters (Credential-Gated):**
  - `RedisRateLimiter` (`RATE_LIMIT_PROVIDER=redis`), S3/R2 SigV4 (`STORAGE_PROVIDER=s3-private`), `RazorpayProvider` (`RAZORPAY_MODE=test`), and `NotificationDelivery` (`EMAIL`, `SMS`, `WHATSAPP`, `PUSH` marked `UNSUPPORTED` until external credentials are configured).
- **Critical Gap Identified:** Currently no `DriverEarningLedgerEntry`, `PayoutBatch`, or `DriverPayout` models exist; customer payment capture does not yet record an immutable driver earning/settlement ledger entry, and no `/[locale]/driver/earnings` or `/[locale]/driver/payouts` routes exist.

---

## 2. Business Decision Dependency Matrix (`docs/OPEN_BUSINESS_DECISIONS.md`)

| Decision ID | Current Status | Existing Dependencies | Financial / Legal Implication | Safe Foundation (Can Proceed) | Blocked Until Approved |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **OBD-01** (Commission `5%` vs `15%`) | **Unresolved** | `pricing.demo.platform_commission_bps`, `fare-calculator.ts` | Determines platform revenue share per trip | Configurable `SystemSetting` bps + historical snapshot on ledger | Hardcoding or activating commercial default commission rate |
| **OBD-02** (Hourly, Half-Day, Full-Day, Outstation Rates) | **Unresolved** | `pricing.demo.city_hourly_base_paise`, `BookingType` | Determines tariff structure across trip types | Configurable `SystemSetting` tariff keys (integer paise, demo-labeled) | Publishing binding commercial tariffs |
| **OBD-03** (GST, TDS, Driver Payouts & Tax) | **Unresolved** | `Payment`, `Refund`, `driver_portal_payout_tax_settings_mobile` | SAC code, GST (5% vs 18%), TDS (194C/194O) compliance liability | Immutable pre-tax `DriverEarningLedgerEntry`, `PayoutBatch`, `DriverPayout` schema + read-only `/driver/earnings` & `/driver/payouts` UI | Computing GST/TDS deductions, tax invoices, storing bank details, or executing live payouts |
| **OBD-09** (Cancellation, Refund & Surge Rules) | **Unresolved** | `customerCancelBookingRepo`, `initiateRefundRepo` | Consumer protection & driver cancellation compensation | Configurable `SystemSetting` placeholder keys (disabled by default) | Automated cancellation fees or surge multipliers |

---

## 3. Proposed Phase 12 Functional & Technical Architecture

### A. Financial Architecture (`src/modules/finance/` or `src/modules/payment/`)
- **Immutable Ledger Separation:** Customer `Payment` capture (`CAPTURED`), `Refund` adjustments, `DriverEarningLedgerEntry` (gross fare, platform commission snapshot, net pre-tax driver share, `PENDING_SETTLEMENT | SETTLED | ADJUSTED`), and `DriverPayout` (`PENDING | PROCESSING | SETTLED | FAILED`) remain strictly distinct concepts.
- **Integer Paise & Idempotency:** All monetary amounts stored as `Int` (paise). Ledger creation on payment capture uses `paymentId @unique` / idempotency keys inside `Serializable` transactions; historical ledger rows are never mutated silently (adjustments append a reversing/adjustment entry).
- **No Plaintext Bank Secrets:** Do **not** store raw bank account numbers/IFSC or payout-provider secrets in Phase 12 until `OBD-03` and payout provider (e.g., RazorpayX) tokenization/compliance are approved.

### B. Database / API / UI Plan (Safe Scope Only)
1. **Database (Additive Prisma Migration):**
   - `DriverEarningLedgerEntry` (`id`, `driverProfileId`, `tripId`, `paymentId` `@unique`, `grossAmountPaise`, `commissionBpsSnapshot`, `commissionPaise`, `driverNetPaise`, `status`, `payoutId?`, `createdAt`)
   - `DriverPayout` (`id`, `payoutRef` `@unique`, `driverProfileId`, `amountPaise`, `currency`, `status`, `idempotencyKey` `@unique`, `providerName`, `providerPayoutId?`, `failureReason?`, `initiatedByAdminId?`, `settledAt?`, `createdAt`, `updatedAt`)
2. **APIs (`Cache-Control: no-store`, Zod `.strict()`, CSRF `assertSameOriginRequest`, Rate-Limited):**
   - `GET /api/driver/earnings` (`driver:read:self`) — driver's own real ledger totals & trip-wise breakdown.
   - `GET /api/driver/payouts` (`driver:read:self`) — driver's own payout/settlement history (read-only).
   - `GET /api/admin/operations/reconciliation` (`admin:access`) — payment/refund counts, failed notifications count, open disputes count, pending settlement totals.
3. **UI Routes (11 Locales + Urdu RTL, Stitch-Aligned):**
   - `/[locale]/driver/earnings` (`driver_portal_kyc_earnings_mobile`) — real totals, empty state when 0 entries, zero GST/TDS deductions.
   - `/[locale]/driver/payouts` (`driver_portal_payout_tax_settings_mobile`) — payout history + explicit `OBD-03` pending-CA-compliance notice (no fake bank form).
   - `/[locale]/admin` (`admin_portal_operations_financial_dashboard`) — real operational reconciliation summary cards.

---

## 4. External Provider Integration Plan
- **Verified Locally (Test/Adapter Mode Only):** Razorpay (`test`), Upstash Redis (`RedisRateLimiter` unit-tested), S3/R2 SigV4 (`createS3PresignedUrl` unit-tested), Notification adapters (`IN_APP` live; `EMAIL`/`SMS`/`WHATSAPP`/`PUSH` `UNSUPPORTED`).
- **Blocked / Requires Credentials & Commercial Hosting:** Live Upstash Redis, Live S3/R2 bucket, SMTP/SES, Indian DLT SMS, WhatsApp Cloud API, Web Push VAPID, Razorpay Live Mode, RazorpayX Payouts, and Vercel Pro (or equivalent commercial host; Vercel Hobby is strictly non-commercial).

---

## 5. Image & Asset Manifest
See `docs/NEXT_PHASE_IMAGE_ASSET_REQUIREMENTS.md`: **`No additional image assets are required for this phase.`**
