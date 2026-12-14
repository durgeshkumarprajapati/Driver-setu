# DriverSetu — Mobile OTP Security Specification (Phase 2)

## 1. Separation from Future Trip OTPs
- **Authentication OTPs (`OtpChallenge`)** are strictly for login and `+91` mobile number verification.
- **Trip Start/End OTPs** (Phase 3+) will use a separate domain model and verification flow tied to active bookings. They are **not** shared.

## 2. Cryptographic & Lifecycle Controls
- **Generation:** 6-digit numeric code generated with `crypto.randomInt(100000, 1000000)`.
- **Hashing:** Stored exclusively as `SHA-256(code + ":" + otpSecret)` in `OtpChallenge.codeHash`. Raw OTPs are never stored in PostgreSQL, logs, cookies, or browser storage.
- **Expiry:** 5 minutes (`OTP_TTL_SECONDS = 300`).
- **Attempt Limit:** Maximum 5 verification attempts per challenge; exceeding locks the challenge and logs `OTP_VERIFICATION_FAILED`.
- **Resend Cooldown:** Minimum 60 seconds between OTP dispatches to the same `(normalizedMobile, purpose)`.
- **Single-Use & Invalidation:** Requesting a new OTP invalidates any previous unconsumed challenges for that `(normalizedMobile, purpose)`. Successful verification sets `consumedAt = now()`, preventing reuse.

## 3. Provider Abstraction (`src/modules/identity/infrastructure/otp/`)
- `OtpProvider` interface decouples OTP delivery from business logic.
- **Development/Test Adapter (`TestOtpProvider`):** Captures dispatched OTPs in memory for automated tests without `console.log` exposure and without requiring live SMS credentials.
- **Production Requirement:** Before production launch, integrate a DLT-registered Indian SMS provider (e.g., MSG91 / Gupshup / Twilio India) implementing `OtpProvider` with explicit `OTP_PROVIDER` env selection.
