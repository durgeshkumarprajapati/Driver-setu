# DriverSetu — Booking Security Controls (Phase 4)

1. **Server-Side RBAC:** Customers (`booking:create`, `booking:cancel_own`) cannot accept/reject bookings or modify driver availability. Drivers (`driver:availability:manage`, `booking:respond_assigned`) cannot create bookings as customers.
2. **Ownership Isolation:** `getBookingByIdForActor` allows access only when `customerUserId === session.userId` or `driverProfile.userId === session.userId`.
3. **Anti-Mass-Assignment:** Strict Zod `.strict()` schemas reject `status`, `customerUserId`, or arbitrary state overrides.
4. **No Public Caching:** All `/api/bookings/*`, `/api/driver/*`, and `/api/discovery/*` routes return `Cache-Control: no-store`.
5. **Rate Limiting:** `POST /api/bookings` is rate-limited per authenticated customer (`15` requests/min).
