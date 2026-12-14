# DriverSetu — Driver Domain Architecture (Phase 4)

## 1. Module Structure (`src/modules/driver/`)
- `domain/driver-eligibility.ts`: Pure eligibility rule (`isDriverEligibleForDiscovery`).
- `domain/availability.ts`: Window validation (30m–30d, UTC) and overlap detection.
- `validation/driver-schema.ts`: Strict Zod schemas for availability creation and updates.
- `infrastructure/driver-availability-repository.ts`: Prisma persistence scoped to `driverProfile.userId`, mapping PostgreSQL `23P01` exclusion errors to `ConflictError`.
- `presentation/`: `DriverAvailabilityPanel` and `DriverBookingsPanel`.

## 2. Eligibility Separation
- Registering a driver creates `DriverProfile(onboardingStatus: REGISTERED, isOperationallyEligible: false, isPublicVisible: false)`.
- Registered drivers **do not** appear in customer discovery until `isOperationallyEligible && isPublicVisible && user.status === 'ACTIVE' && onboardingStatus !== 'SUSPENDED'`.
- Demo drivers seeded via `prisma/seed.ts` are explicitly marked `isDemoData: true`.
