# DriverSetu — Trip Event Audit (Phase 5)

- Every trip lifecycle transition and OTP request/failure writes an immutable `TripEvent` row (`TRIP_CREATED`, `DRIVER_EN_ROUTE`, `DRIVER_ARRIVED`, `START_OTP_REQUESTED`, `START_OTP_VERIFICATION_FAILED`, `TRIP_STARTED`, `END_OTP_REQUESTED`, `END_OTP_VERIFICATION_FAILED`, `TRIP_COMPLETED`).
- Events record `tripId`, `eventType`, `actorUserId`, `outcome`, `correlationId`, safe `metadataJson` (e.g., `reason: 'expired' | 'code_mismatch' | 'max_attempts'`), and `createdAt`.
- **Never logged or stored in events:** Raw OTPs, OTP hashes, session tokens, or passwords.
- Normal customer and driver APIs have no update/delete endpoints for `TripEvent`.
