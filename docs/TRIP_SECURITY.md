# DriverSetu — Trip Security Controls (Phase 5)

1. **Role & Ownership Separation:** Customers (`trip:otp:request`) cannot call driver transition or OTP verification endpoints (`trip:update_status`, `trip:otp:verify`). Drivers cannot view `activeCustomerOtp`.
2. **Assignment Guard:** Only the assigned `driverProfile.userId` can transition or verify OTPs for a trip.
3. **Concurrent Verification Protection:** `verifyTripOtpAndTransitionRepo` uses `Serializable` transactions with `P2034` retry so two simultaneous OTP submissions cannot both consume the challenge.
4. **Rate Limiting:** OTP request (`5`/min) and OTP verification (`10`/min) are rate-limited per `(userId, tripId)`.
