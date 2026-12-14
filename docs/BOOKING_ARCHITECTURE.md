# DriverSetu — Booking Architecture (Phase 4)

## 1. Scope Boundary
Phase 4 implements booking creation, driver acceptance/rejection, and customer cancellation across the approved initial states:
`REQUESTED` → `ACCEPTED` | `REJECTED` | `CANCELLED` (and `ACCEPTED` → `CANCELLED` before `scheduledStartAt`).

Trip execution (`DRIVER_EN_ROUTE`, `ARRIVED`, `IN_PROGRESS`, `COMPLETED`, Start/End OTPs) and Razorpay payments belong to Phase 5+.

## 2. Concurrency & Idempotency
- **PostgreSQL GiST Exclusion Constraint:** `Booking_no_overlapping_active_driver_slot` (`EXCLUDE USING gist ("driverProfileId" WITH =, tsrange("scheduledStartAt", "scheduledEndAt", '[)') WITH &&) WHERE ("status" IN ('REQUESTED', 'ACCEPTED'))`) guarantees at the database level that two concurrent booking requests cannot reserve overlapping slots for the same driver.
- **Serializable Transaction + Retry:** `createBookingRepo` and `driverAcceptBookingRepo` execute inside `Serializable` transactions with `P2034` retry handling.
- **Idempotency:** `BookingIdempotencyKey` (`@@unique([customerUserId, idempotencyKey])`) ensures duplicate retries return the original booking without double-booking.
- **Audit Trail:** Every transition inserts an immutable `BookingAuditEvent` with `actorUserId`, `fromStatus`, `toStatus`, `reason`, and `correlationId`.
