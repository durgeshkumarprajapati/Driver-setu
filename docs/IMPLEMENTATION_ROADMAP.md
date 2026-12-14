# DriverSetu — Implementation Roadmap

## Phase 0: Requirements & Design Audit (Completed)
- Inspect fresh repository, `DRIVERSETU.pdf` (31 screens), and Stitch design archive.
- Establish `docs/` baseline: Product Requirements, Screen Inventory, Architecture, Security Requirements, Booking Lifecycle, Open Business Decisions, and Roadmap.

## Phase 1: Project Foundation (Current Phase)
- **Bootstrap:** Next.js 16 App Router, React 19, TypeScript strict mode, Tailwind CSS, shadcn/ui, ESLint, Prettier/formatting, `.env.example`, `README.md`.
- **Architecture:** Modular monolith directory skeleton (`src/modules/*`, `src/shared/*`), no premature business workflows.
- **Internationalization:** `next-intl` for 11 locales (`en`, `hi`, `bn`, `mr`, `te`, `ta`, `gu`, `ur`, `kn`, `or`, `ml`), native-language selector, English fallback, Urdu RTL (`dir="rtl"`), CSS logical properties, dictionary key parity validation.
- **Design Foundation:** DriverSetu tokens (`#102746`, `#D9B978`, `#F7F5F0`, `#263445`), Manrope + Inter + Red Hat Mono fonts, reusable UI primitives (Button, Input, Select, Card, Badge, Dialog, Dropdown, Toast, Loading/Empty/Error states).
- **Database Foundation:** PostgreSQL + Prisma 7 (`@prisma/adapter-pg`, `pg`), central client, validated `DATABASE_URL`, foundational schema (`SystemConfig` / health / demo seed), migration & seed scripts.
- **Security Foundation:** Central Zod env validation, secure HTTP headers, error hierarchy, structured logger with sensitive-field redaction, RBAC/authorization contracts, private storage contracts.
- **Quality Foundation:** Vitest unit tests, Playwright smoke & RTL tests, typecheck, lint, production build verification.

---
*Stop after Phase 1 for review and approval before starting Phase 2.*

## Phase 2: Identity, Profiles & Access Control (Completed)
- Custom server-side opaque sessions (`ds_session` HttpOnly cookie, SHA-256 `tokenHash` in PostgreSQL).
- Customer, Driver (`REGISTERED` status), and Admin identity, Argon2id password hashing, `+91` Mobile OTP abstraction, password reset, RBAC guards, and `AuthAuditLog`.

## Phase 3: Customer Domain, Profiles, Saved Locations & Preferences (Completed)
- `src/modules/customer/` modular domain (`CustomerProfile` extensions, `CustomerSavedLocation` with PostgreSQL partial unique index for atomic default consistency, `CustomerPreference`).
- Protected `/api/customer/*` endpoints (`Cache-Control: no-store`, strict Zod anti-mass-assignment, rate limiting).
- Localized Customer Portal (`/customer`, `/customer/locations`, `/customer/preferences`) across all 11 locales including Urdu RTL.

## Phase 4: Driver Discovery, Availability & Booking Management (Completed)
- `src/modules/driver/` (`DriverProfile` eligibility, `DriverServiceArea`, `DriverAvailability` with PostgreSQL `btree_gist` overlap exclusion).
- `src/modules/discovery/` (real PostgreSQL search & filters, privacy-preserving public profiles).
- `src/modules/booking/` (`Booking`, `BookingAuditEvent`, `BookingIdempotencyKey`, PostgreSQL GiST exclusion constraint for concurrent booking protection, `REQUESTED` → `ACCEPTED` | `REJECTED` | `CANCELLED`).
- Vercel Hobby compatibility documented in `docs/VERCEL_FREE_DEPLOYMENT.md`.

## Phase 5: Trip Execution, Lifecycle & Start/End OTP (Completed)
- `src/modules/trip/` (`Trip`, `TripOtpChallenge`, `TripEvent` immutable audit).
- Server-enforced lifecycle (`ACCEPTED_PENDING_START` → `DRIVER_EN_ROUTE` → `DRIVER_ARRIVED` → `TRIP_IN_PROGRESS` → `TRIP_COMPLETED`).
- Cryptographic Start & End Trip OTPs (HMAC-SHA256 verification + AES-256-GCM customer-only server decryption; zero offline OTP storage).

## Phase 6: Payments, Razorpay Integration & Refund Foundation (Completed)
- `src/modules/payment/` (`Payment`, `PaymentIdempotencyKey`, `PaymentWebhookEvent`, `Refund`, `PaymentAuditEvent`).
- `PaymentProvider` abstraction (`RazorpayProvider` + isolated `TestPaymentProvider`), server-calculated integer paise amounts from `SystemSetting`, raw-body HMAC-SHA256 webhook verification with replay protection, and admin-gated partial/full refunds.
- Localized Customer Payments UI (`/customer/payments`, `/customer/payments/[paymentId]`) across all 11 locales including Urdu RTL.

## Phase 7: Google OAuth 2.0 Authentication & Secure Account Linking (Completed)
- `UserOAuthAccount` & `OAuthStateChallenge` models (`20261127100241_phase7_google_oauth`).
- Authorization Code + PKCE (S256), `jose` JWKS ID token verification, `ds_oauth_bind` browser binding, anti-email-takeover account linking, and Stitch `Continue with Google` + Customer Profile linking UI across 11 locales and Urdu RTL.

---
*Stop after Phase 7 for review and approval before starting Phase 8.*

## Phase 8: Vehicles, Driver KYC & Admin Operations (Completed)
- Customer vehicle management (`vehicles` module).
- Private KYC document upload (`drivers` module) + Admin KYC Verification Workspace (`administration` module).
- Admin configurable pricing/commission rules (subject to `OPEN_BUSINESS_DECISIONS.md` resolution).

## Phase 4: Operations, Disputes, Notifications & Hardening (Completed)
- Notifications (`notifications` module) across all 11 locales.
- Admin disputes/reviews, offers/coupons, audit logs.
- PWA hardening (without offline OTP caching), performance/security audit, production readiness.

## Phase 10: Customer Experience, Driver Insights & Fare Transparency (Completed)
- Customer onboarding wizard (`/[locale]/customer/onboarding`, `onboardingCompletedAt` on `CustomerProfile`).
- Public fare & commission calculator (`/[locale]/calculator`) using configurable `SystemSetting` pricing rules (excluding GST/TDS per `OBD-03`).
- Driver performance & ratings dashboard (`/[locale]/driver/performance`) aggregated from real bookings, completed trips, and `PUBLISHED` `TripReview` records.

## Phase 11: Security, Infrastructure Hardening & Admin Role Management (Completed)
- Security remediation: uniform `Cache-Control: no-store`, consistent rate limiting, CSRF `Origin` validation, and `Content-Security-Policy`.
- Production infrastructure adapters: Redis distributed rate limiter (`RATE_LIMIT_PROVIDER=redis`), S3/R2 private object storage signed URLs (`STORAGE_PROVIDER=s3`), and cursor pagination for unified admin audit logs.
- Admin Roles & Permissions UI (`/[locale]/admin/roles`) with last-admin and self-suspension safeguards.

## Phase 12: Commercial Operations, Driver Earnings & Production Integrations (Completed — Final Audit & Corrections Verified)
- Immutable `DriverEarningLedgerEntry` & `DriverPayout` schema and capture-time ledger recording (integer paise, excluding GST/TDS pending `OBD-03`).
- Append-only `REFUND_ADJUSTMENT` ledger entries (`refundId @unique`, `parentEntryId`, `isDemoDerived`, `pricingSettingKey`) with PostgreSQL partial unique index `"DriverEarningLedgerEntry_one_earning_per_payment"` preserving original `EARNING` rows.
- Read-only Driver Earnings (`/[locale]/driver/earnings`) & Payout History (`/[locale]/driver/payouts`) dashboards backed strictly by persisted ledger/payment records.
- Admin operational reconciliation endpoint & overview (`/api/admin/operations/reconciliation` on `/[locale]/admin`) gated by dedicated `admin:operations:reconciliation:read` permission (super-admin only, not implied by ordinary `admin:access`) with audit logging and 9 persisted reconciliation metrics.
