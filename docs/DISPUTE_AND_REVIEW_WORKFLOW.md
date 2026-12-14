# DriverSetu — Dispute & Review Workflow

## 1. Trip Disputes (`TripDispute`)
- **Creation (`POST /api/disputes`)**: Verified customer or assigned driver on the booking/trip may submit a dispute (`SERVICE_QUALITY`, `BILLING_ISSUE`, `SAFETY_CONCERN`, `DRIVER_BEHAVIOR`, `CUSTOMER_BEHAVIOR`, `OTHER`). Server-side ownership is enforced; duplicate `OPEN`/`UNDER_REVIEW` disputes by the same actor for the same trip are rejected (`409 Conflict`).
- **State Machine**: `OPEN` → `UNDER_REVIEW` → `RESOLVED` | `DISMISSED`. Terminal states (`RESOLVED`, `DISMISSED`) cannot transition further and require a `resolutionNote` (min 5 chars).
- **Payment/Refund Isolation**: Opening or resolving a dispute **never** automatically mutates `Payment` or triggers a `Refund`. Any financial adjustment must go through the authorized `/api/payments/[paymentId]/refund` workflow.
- **Audit & Notifications**: Admin transitions record `AdminAuditLog` (`DISPUTE_UNDER_REVIEW`, `DISPUTE_RESOLVED`, `DISPUTE_DISMISSED`) inside a `Serializable` transaction and notify the dispute reporter.

## 2. Trip Reviews (`TripReview`)
- **Eligibility (`POST /api/reviews`)**: Only the booking's `customerUserId` may review a trip, and only after `trip.status === 'TRIP_COMPLETED'`.
- **Single-Review Constraint**: Enforced at both service and database levels (`tripId @unique`, `bookingId @unique`). Rating is validated as integer `1..5`.
- **Moderation (`PATCH /api/admin/reviews/[reviewId]`)**: Admins can moderate reviews (`PUBLISHED | FLAGGED | HIDDEN`) with `AdminAuditLog` tracking (`REVIEW_PUBLISHED`, `REVIEW_FLAGGED`, `REVIEW_HIDDEN`). No synthetic/fake reviews or ratings are generated.
