# Booking prepayment (full fare at booking)

Decided by the product owner on 2026-12-07: **full fare at booking, full refund if the driver declines, free
cancellation** (no cancellation window or fee).

## When it applies
Only when online payments are live (`PAYMENT_PROVIDER=razorpay`) **and** the customer chooses *Online* in the
booking form. With the test provider, or when the customer chooses *Cash*, nothing changes: the fare is paid after
the trip (online or cash) exactly as before. `Booking.prepayRequired` records the decision at creation.

## Lifecycle
1. Customer confirms the booking -> booking `REQUESTED` (hidden from the driver) -> Razorpay Checkout for the full
   fare (`POST /api/bookings/:id/prepay`, then `.../prepay/verify`; the webhook also captures if the browser closed).
2. `BookingPrepayment` becomes `CAPTURED` -> the driver is notified and can see/accept the request.
   A driver can never accept a prepaid booking until it is `CAPTURED` (server-enforced).
3. Unpaid prepaid bookings are cancelled after `PREPAY_EXPIRY_MINUTES` (30) and the slot is freed
   (housekeeping runs when the customer opens their bookings).
4. Driver declines, or customer cancels (any time before the scheduled start) -> full refund through the provider.
   A refund that cannot be sent stays `REFUND_PENDING` and is retried; paying after the booking was already closed
   is refunded immediately.
5. Trip completes -> the prepayment becomes the trip's normal `Payment` (`CAPTURED`) and the driver's earning ledger
   entry is recorded **then** (never at booking).

## Not covered (needs a decision)
- Coupons: cannot be applied to a prepaid booking (the amount is fixed at booking).
- Driver never answers: the request stays open; the customer can cancel for a full refund. No auto-expiry for
  unanswered paid requests has been decided.
- Customer no-show / driver no-show after acceptance, and refunds after the trip has started.
