# DriverSetu — Identity Architecture (Phase 2)

## 1. Repository Audit Summary (Pre-Phase 2)
- **Phase 1 Baseline:** Next.js 16.4.6 App Router, React 19, TypeScript strict mode, Tailwind CSS v4, shadcn/ui, `next-intl` (11 locales with Urdu RTL), PostgreSQL 16 + Prisma 7 (`@prisma/adapter-pg`), Zod env validation, structured redacting logger, and Vitest/Playwright test suites are intact and passing.
- **Stitch Design Reference:** `customer_portal_authentication_login` and `driver_portal_registration_wizard_mobile` define the Midnight Navy + Ivory + Champagne Gold authentication layout, `+91` mobile OTP / email+password toggle, and mobile-first driver registration. Unverified claims (e.g., 24×7 live helpline) and deferred flows (KYC uploads, vehicles, OAuth) are excluded from Phase 2.

## 2. Authentication Architecture Decision
**Selected Approach:** Custom Server-Side Opaque Sessions backed by PostgreSQL + Prisma 7 (`@prisma/adapter-pg`).

### Why Custom Opaque Sessions over Auth.js
1. **Prisma 7 Compatibility:** Zero third-party adapter lag; uses the existing single `PrismaClient` instance in `src/shared/database/prisma.ts`.
2. **Immediate Revocation:** Logout, logout-all-devices, account suspension, and password resets immediately set `revokedAt` in PostgreSQL—impossible with stateless JWTs without a blocklist anyway.
3. **Unified Multi-Factor / Multi-Channel Support:** Seamlessly supports both `+91` Mobile OTP and Email + Argon2id Password under one `Session` model.
4. **Next.js 16 Compatibility:** Works uniformly in Server Components (`cookies()`), Server Actions, and API Route Handlers (`NextRequest`).

## 3. Domain Structure (`src/modules/identity/`)
```text
src/modules/identity/
├── domain/          # Account status, role enums, normalization, password & token helpers
├── application/     # Use-cases: register, login, otp, password reset, email verify, admin bootstrap
├── infrastructure/  # Repositories (Prisma), OTP provider abstraction + dev/test adapter, rate limiter
├── validation/      # Zod schemas for registration, login, OTP, password reset, admin provisioning
├── presentation/    # Localized auth UI components (Login, Register, OTP, Forgot/Reset Password)
└── index.ts         # Public module boundary
```

## 4. Separation of Identity vs. Portal Profiles
- `User` holds core identity (`fullName`, `normalizedEmail`, `normalizedMobile`, `passwordHash`, `status`, `preferredLocale`, verification timestamps).
- `UserRoleAssignment` explicitly maps `CUSTOMER`, `DRIVER`, or `ADMIN` roles.
- `CustomerProfile`, `DriverProfile`, and `AdminProfile` store portal-specific attributes.
- **Critical Invariant:** Creating a `DriverProfile` sets `onboardingStatus = REGISTERED`. It **never** grants operational approval (`APPROVED`) or KYC verification.
