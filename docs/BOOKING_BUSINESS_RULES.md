# DriverSetu — Booking Business Rules (Phase 4)

1. **Future Schedule:** `scheduledStartAt` must be in the future; `durationHours` must be an integer `1..72`.
2. **Booking Types:** `HOURLY`, `HALF_DAY`, `FULL_DAY`, `OUTSTATION`. `OUTSTATION` requires `destinationText`.
3. **Eligibility & Availability:** Target driver must be operationally eligible, publicly visible, have an `AVAILABLE` window covering `[scheduledStartAt, scheduledEndAt]`, and have no overlapping `UNAVAILABLE` window or active booking.
4. **Pricing Policy:** Pricing, commission (`5%` vs `15%`), and GST/TDS remain unresolved in `OPEN_BUSINESS_DECISIONS.md`. Phase 4 does **not** fabricate payable amounts or mark bookings as paid.
5. **Cancellation:** Customers may cancel `REQUESTED` bookings anytime, or `ACCEPTED` bookings prior to `scheduledStartAt`.
