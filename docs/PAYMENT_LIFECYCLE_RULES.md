# DriverSetu — Payment Lifecycle & Refund Rules (Phase 6)

## 1. Payment States (`PaymentStatus`)
- `CREATED` → `PENDING` (provider order created) → `AUTHORIZED` | `CAPTURED` | `FAILED`
- `CAPTURED` → `REFUND_PENDING` | `PARTIALLY_REFUNDED` | `REFUNDED`
- `PARTIALLY_REFUNDED` → `REFUND_PENDING` | `PARTIALLY_REFUNDED` | `REFUNDED`

## 2. Business Rules
1. **Trip Completion Guard:** Payment can be initiated **only** after `Trip.status === 'TRIP_COMPLETED'`.
2. **1-to-1 Trip Payment:** `Payment.tripId` is unique; duplicate initiation returns the existing payment or idempotent record.
3. **No Browser Trust:** Browser redirects or client-supplied amounts never mark a payment `CAPTURED`. Only server-side signature verification or verified webhook processing transitions to `CAPTURED`.
4. **Refunds:** Admin-only (`payment:refund`). Refund amount must be positive integer paise and `refundedPaise + requestedPaise <= amountPaise`.
