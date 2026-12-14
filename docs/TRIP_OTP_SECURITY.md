# DriverSetu — Trip Start & End OTP Security (Phase 5)

> **SUPERSEDED 2026-12-02 - fixed trip PIN, no end-of-trip code.**
> Per-trip Start/End OTP challenges are no longer used. Each customer has ONE fixed 4-digit **trip PIN** that the driver enters to start a trip; completing a trip needs **no code** (the driver taps "Complete trip").
> - **Derivation, not storage:** PIN = first 4 digits of HMAC-SHA256(secret, "customer-trip-pin:v1:<customerId>:<version>") mod 10000 (leading zeros kept). Nothing reversible is stored; `CustomerProfile.tripPinVersion` is bumped to change it. Rotating `SESSION_SECRET` therefore changes every customer's PIN.
> - **Visibility:** shown only to the owning customer (trip page, `GET /api/customer/trip-pin`, `Cache-Control: no-store`), and only until the trip has started. Never in logs, storage or the service worker.
> - **Brute-force limit:** `POST /api/trips/[id]/start-otp/verify` allows 5 wrong PINs per trip within 15 minutes, after which even the correct PIN is refused (HTTP 429) until the customer changes their PIN or the window passes. Attempts are recorded as `START_OTP_VERIFICATION_FAILED` trip events.
> - **Trade-off to be aware of:** a fixed PIN is weaker than a per-trip code: a driver who has learned it can start any later trip of that customer. Mitigation: customers can change it at any time; completion no longer requires the customer at all (disputes cover contested trips).
> - **Retired endpoints (410 Gone):** `start-otp/request`, `end-otp/request`, `end-otp/verify`. New: `POST /api/driver/trips/[tripId]/complete`, `GET|POST /api/customer/trip-pin`.
> The historical text below describes the old design and is kept for reference.


1. **Separate Domain & Purpose:** `TripOtpChallenge` (`START_TRIP` | `END_TRIP`) is completely separate from Phase 2 authentication `OtpChallenge`.
2. **Cryptographic Storage (No Plaintext in DB):**
   - 4-digit OTP generated with `crypto.randomInt(1000, 10000)`.
   - Verification uses HMAC-SHA256 (`codeHash`) bound to `(tripId, purpose, code)` with `timingSafeEqual`.
   - Customer display uses AES-256-GCM (`encryptedCode`) decrypted strictly on the server for the owning authenticated customer (`Cache-Control: no-store`).
3. **No Offline Storage:** Start/End OTPs are **never** stored in `localStorage`, `sessionStorage`, IndexedDB, Service Worker caches, or logs.
4. **Expiry, Attempt Limits & Atomic Consumption:** 10-minute expiry, max 5 attempts per challenge, prior challenges invalidated on new request, and `Serializable` transaction ensures concurrent verifications cannot both succeed.
5. **Delivery Status:** SMS delivery is **not** active in Phase 5; `deliveryMode: 'server_session_only'` is explicitly reported.
