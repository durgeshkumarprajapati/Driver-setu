# DriverSetu — Product Requirements Baseline (Phase 0)

## 1. Product Definition
DriverSetu is an India-first **professional driver-booking marketplace** where **customers book verified professional drivers to operate the customer's own vehicle**.

> **Core Boundary:** DriverSetu is **not** a taxi, cab, or ride-hailing marketplace. Vehicles belong to the customer; drivers provide chauffeuring services for the customer's own car.

## 2. Target Portals & Roles
1. **Customer Portal (`/[locale]/customer/...`)**: Vehicle owners booking drivers for city hourly trips, outstation trips, or recurring commutes, managing saved vehicles/addresses, payments, and live trip OTPs.
2. **Driver Portal (`/[locale]/driver/...`)**: Professional drivers registering, submitting KYC documents, accepting/declining booking requests, verifying Start/End trip OTPs on the server, and viewing earnings/payouts.
3. **Admin Console (`/[locale]/admin/...`)**: Operations, KYC verification workspace, pricing/surge configuration (configurable), offers/coupons, disputes/reviews, roles/audit logs, and later-phase fleet monitoring.
4. **Public Website (`/[locale]/...`)**: Landing page, how it works, driver discovery preview, fare/commission estimator, and authentication entry points.

## 3. Confirmed Baseline Decisions

| Area | Confirmed Baseline |
| :--- | :--- |
| **Product Model** | Drivers operate the customer's own vehicle; not a taxi marketplace |
| **Roles** | `CUSTOMER`, `DRIVER`, `ADMIN` (with granular admin sub-roles in later phases) |
| **Architecture** | Modular Monolith (`src/modules/*` + `src/shared/*`) |
| **Frontend** | Next.js 16 App Router, React 19, TypeScript (`strict: true`) |
| **UI & Styling** | Tailwind CSS, shadcn/ui, DriverSetu Heritage Mobility Design System |
| **Database** | PostgreSQL with Prisma 7 (`@prisma/adapter-pg` + `pg`) |
| **Validation** | Zod (server-side validation for all untrusted inputs) |
| **Localization** | `next-intl` across 11 locales (English + 10 Indian languages, including Urdu RTL) |
| **Currency** | INR (`₹`), stored exclusively in **integer paise** (`100 paise = ₹1`) |
| **Payments** | Razorpay (Test mode for demo; live mode gated behind production readiness) |
| **Document Storage** | Private object storage with signed/authenticated access (never public buckets) |
| **Testing** | Vitest (unit/integration) + Playwright (E2E/smoke) |
| **Environments** | Separate Demo and Production environments |

## 4. Localization & Accessibility Requirements
DriverSetu must support **11 locales** from day one across all portals, validation messages, notifications, and emails:

| Code | Language | Native Name | Script Direction |
| :--- | :--- | :--- | :--- |
| `en` | English | English | `ltr` (Default) |
| `hi` | Hindi | हिन्दी | `ltr` |
| `bn` | Bengali | বাংলা | `ltr` |
| `mr` | Marathi | मराठी | `ltr` |
| `te` | Telugu | తెలుగు | `ltr` |
| `ta` | Tamil | தமிழ் | `ltr` |
| `gu` | Gujarati | ગુજરાતી | `ltr` |
| `ur` | Urdu | اردو | `rtl` |
| `kn` | Kannada | ಕನ್ನಡ | `ltr` |
| `or` | Odia | ଓଡ଼ିଆ | `ltr` |
| `ml` | Malayalam | മലയാളം | `ltr` |

- **Urdu RTL Parity:** `<html lang="ur" dir="rtl">`, CSS logical properties (`ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`), no hardcoded `left`/`right` layout assumptions.
- **Fallback:** Missing translations fall back safely to English (`en`) in runtime while failing validation checks in CI/tests if keys are missing.

## 5. Mandatory Safety Correction (PDF Override)
- **Trip OTPs (Start OTP / End OTP):** The Stitch PDF (`pwa_experience_install_offline_update_states_mobile`) depicts offline access to active trip OTPs. **This is explicitly overridden for safety and integrity:**
  - DriverSetu will **never** store, persist, or cache Start/End trip OTPs in `localStorage`, `sessionStorage`, IndexedDB, Service Worker caches, or client cookies.
  - All trip OTP generation, expiration, rate-limiting, and verification **must execute strictly on the server**.

## 6. Demo vs. Production Scope
| Capability | Demo Environment | Production Environment |
| :--- | :--- | :--- |
| **Data** | Clearly labeled demo/seed data (cities, sample drivers, sample vehicles) | Real user-generated data only; no fake metrics |
| **Payments** | Razorpay Test Mode | Razorpay Live Mode with webhook signature verification & reconciliation |
| **KYC / Verification** | Admin manual review of uploaded demo/test documents | Confirmed legal & API integration (Aadhaar/DigiLocker, Police, RTO/Parivahan) |
| **Support** | Standard async support / ticket queue | 24×7 helpline only when staffing and SLA exist |
| **Live Fleet Map** | Static/simulated demo coordinates if shown | Real-time location only with explicit driver consent & privacy controls |
