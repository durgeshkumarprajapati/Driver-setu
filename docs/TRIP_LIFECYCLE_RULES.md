# DriverSetu — Trip Lifecycle Rules (Phase 5)

> **SUPERSEDED 2026-12-02 - fixed trip PIN, no end-of-trip code.**
> Per-trip Start/End OTP challenges are no longer used. Each customer has ONE fixed 4-digit **trip PIN** that the driver enters to start a trip; completing a trip needs **no code** (the driver taps "Complete trip").
> - **Derivation, not storage:** PIN = first 4 digits of HMAC-SHA256(secret, "customer-trip-pin:v1:<customerId>:<version>") mod 10000 (leading zeros kept). Nothing reversible is stored; `CustomerProfile.tripPinVersion` is bumped to change it. Rotating `SESSION_SECRET` therefore changes every customer's PIN.
> - **Visibility:** shown only to the owning customer (trip page, `GET /api/customer/trip-pin`, `Cache-Control: no-store`), and only until the trip has started. Never in logs, storage or the service worker.
> - **Brute-force limit:** `POST /api/trips/[id]/start-otp/verify` allows 5 wrong PINs per trip within 15 minutes, after which even the correct PIN is refused (HTTP 429) until the customer changes their PIN or the window passes. Attempts are recorded as `START_OTP_VERIFICATION_FAILED` trip events.
> - **Trade-off to be aware of:** a fixed PIN is weaker than a per-trip code: a driver who has learned it can start any later trip of that customer. Mitigation: customers can change it at any time; completion no longer requires the customer at all (disputes cover contested trips).
> - **Retired endpoints (410 Gone):** `start-otp/request`, `end-otp/request`, `end-otp/verify`. New: `POST /api/driver/trips/[tripId]/complete`, `GET|POST /api/customer/trip-pin`.
> The historical text below describes the old design and is kept for reference.


| Current State | Next State | Authorized Actor | Server Guard |
| :--- | :--- | :--- | :--- |
| `ACCEPTED_PENDING_START` | `DRIVER_EN_ROUTE` | Assigned Driver | `trip:update_status` |
| `DRIVER_EN_ROUTE` | `DRIVER_ARRIVED` | Assigned Driver | `trip:update_status` |
| `DRIVER_ARRIVED` | `TRIP_IN_PROGRESS` | Assigned Driver (via Server) | Valid `START_TRIP` OTP |
| `TRIP_IN_PROGRESS` | `TRIP_COMPLETED` | Assigned Driver (via Server) | Valid `END_TRIP` OTP |

- Skipping states, restarting completed trips, or executing trips for rejected/cancelled bookings is blocked server-side (`ConflictError`).
- Customers cannot modify driver trip status directly.
