# DriverSetu — Security & Privacy Requirements (Phase 0)

## 1. Authentication & Authorization (RBAC Matrix)
- **Roles:** `CUSTOMER`, `DRIVER`, `ADMIN` (and `GUEST` for unauthenticated public routes).
- **Server-Side Enforcement:** Every protected API route and Server Action must verify the authenticated session and check role/resource ownership on the server before executing any read or write.
- **No Fake Auth / No Client-Side Trust:** Never trust `userId`, `role`, or `price` sent from the client.

### Role & Permission Matrix (Baseline)
| Capability / Resource | Guest | Customer | Driver | Admin |
| :--- | :---: | :---: | :---: | :---: |
| View public pages & fare estimator | Allow | Allow | Allow | Allow |
| Manage own profile & preferences | Deny | Own only | Own only | Own + Support |
| Manage vehicles & saved addresses | Deny | Own only | Deny | Read (Support) |
| Search verified drivers | Allow (public summary) | Allow | Deny | Allow |
| Create booking & initiate payment | Deny | Own only | Deny | Deny |
| Accept/decline assigned booking | Deny | Deny | Assigned only | Override (logged) |
| View trip Start/End OTP | Deny | Own active trip | Never (Driver *submits* OTP) | Audit/Support only |
| Verify trip Start/End OTP | Deny | Deny | Assigned active trip (server) | Emergency override (logged) |
| Upload KYC documents | Deny | Deny | Own only | Deny |
| Approve/reject Driver KYC | Deny | Deny | Deny | Allow (audited) |
| Configure pricing/commission/offers | Deny | Deny | Deny | Allow (audited) |
| View audit logs & disputes | Deny | Own disputes | Own disputes | Allow |

## 2. Trip OTP Security (Mandatory Override)
- **No Offline Storage:** Start OTP and End OTP must **never** be stored in `localStorage`, `sessionStorage`, IndexedDB, Service Worker cache, or unencrypted client state across page reloads.
- **Server-Only Verification:** OTPs are generated on the server using a cryptographically secure PRNG (`crypto.randomInt`), stored hashed (or short-lived encrypted) in PostgreSQL with an expiry timestamp and attempt counter, and verified strictly on the server.
- **Rate Limiting:** Lock/throttle OTP verification after repeated failed attempts to prevent brute-force guessing.

## 3. Sensitive Data Handling & Logging
- **Redaction:** Structured logger (`src/shared/logger/`) must automatically redact keys matching `password`, `otp`, `token`, `secret`, `authorization`, `cookie`, `aadhaar`, `pan`, `license`, `card`, `cvv`, `bankAccount`, `upi`.
- **Prohibited in Logs:** Raw passwords, OTP values, JWTs/session tokens, Razorpay secrets/signatures, and KYC document contents/URLs.
- **Environment Secrets:** All secrets are read exclusively through `src/shared/env/` validated by Zod. Never commit `.env` files or hardcode fallback secrets.

## 4. Private Document Storage (KYC & Vehicle RC)
- KYC documents (Driving Licence, Aadhaar/ID, Police Clearance, Vehicle RC/Insurance) must be stored in **private object storage** (never a public S3/GCS bucket or `public/`).
- Access is granted only via short-lived, server-generated signed URLs after verifying the requester is either the document owner (`DRIVER` / `CUSTOMER`) or an authorized `ADMIN` with an audit log entry.
- Validate file MIME types (magic bytes/extension) and size limits on upload.

## 5. HTTP & Transport Security
- Configure secure HTTP headers in `next.config.ts`:
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: DENY`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy` (restrict camera/microphone/geolocation unless explicitly needed)
  - `Strict-Transport-Security` (in production HTTPS)
  - Content-Security-Policy (CSP) baseline compatible with Next.js & Razorpay (when enabled).
- **Input Validation:** Every API request body, query param, and route param is validated with Zod before use.

## 6. Privacy & Location Consent
- Live location tracking (Customer trip tracking & later-phase Admin fleet monitor) must only collect coordinates during active/consent-granted states, with clear driver consent and retention limits.
