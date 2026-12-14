# DriverSetu — Authentication Flows (Phase 2)

## 1. Customer Registration & Login
- **Registration (`POST /api/auth/register/customer`):**
  1. Validates `fullName`, `+91` `mobileNumber`, optional `email`, `password` (min 8 chars, upper/lower/digit), and `preferredLocale`.
  2. Normalizes mobile (`+91XXXXXXXXXX`) and email (lowercase, trimmed).
  3. Checks uniqueness in a Prisma transaction; returns a generic conflict/error without leaking sensitive internals.
  4. Hashes password with **Argon2id** (`memoryCost: 65536`, `timeCost: 3`, `parallelism: 4`).
  5. Creates `User` (`ACTIVE` or `PENDING_VERIFICATION`—mobile verification challenge issued), `UserRoleAssignment(CUSTOMER)`, and `CustomerProfile`.
  6. Records `USER_REGISTERED` audit event and issues an `HttpOnly` session cookie.
- **Email/Password Login (`POST /api/auth/login/password`):**
  1. Rate-limited by IP + normalized identifier.
  2. Verifies Argon2id hash; performs constant-behavior dummy hash check when user is not found to mitigate timing enumeration.
  3. Checks account status (`ACTIVE` / `PENDING_VERIFICATION` allowed; `SUSPENDED` / `DISABLED` blocked).
  4. Rotates/creates a new server-side `Session`, sets `ds_session` cookie, logs `LOGIN_SUCCEEDED` or `LOGIN_FAILED`.

## 2. Driver Registration & Login
- **Registration (`POST /api/auth/register/driver`):**
  - Same secure identity pipeline, assigning `UserRoleAssignment(DRIVER)` and `DriverProfile(onboardingStatus: REGISTERED)`.
  - Does **not** grant booking or KYC approval.
- **Login:** Supports both password login and `+91` mobile OTP login via `/[locale]/driver/login`.

## 3. Mobile OTP Authentication (`+91`)
1. **Request OTP (`POST /api/auth/otp/request`):** Validates `+91` number, enforces resend cooldown (60s) and rate limits, invalidates prior unconsumed challenges for the same `(normalizedMobile, purpose)`, generates a 6-digit CSPRNG OTP (`crypto.randomInt`), stores SHA-256(`otp + pepper/salt`), and dispatches via `OtpProvider` interface.
2. **Verify OTP (`POST /api/auth/otp/verify`):** Validates expiry (5 minutes), max attempts (5), and hash match. Marks `consumedAt`, sets `mobileVerifiedAt` on the user if applicable, and creates a session for `LOGIN` purpose.

## 4. Password Recovery & Email Verification
- **Forgot Password (`POST /api/auth/password/forgot`):** Always returns HTTP 200 generic success message (prevents account enumeration). If an active user exists, generates a 32-byte CSPRNG token, stores its SHA-256 hash in `PasswordResetToken` (15-minute TTL, single-use), and logs `PASSWORD_RESET_REQUESTED`.
- **Reset Password (`POST /api/auth/password/reset`):** Validates token hash, expiry, and `usedAt IS NULL`. Inside a transaction: updates `passwordHash` (Argon2id), marks token `usedAt`, revokes **all active sessions** for that user, and logs `PASSWORD_RESET_COMPLETED`.

## 5. Admin Provisioning & Login
- **No Public Admin Signup:** Public registration endpoints only create `CUSTOMER` or `DRIVER` accounts.
- **Initial Super-Admin Bootstrap:** Controlled one-time CLI script (`scripts/bootstrap-super-admin.ts`) requiring explicit environment/CLI input (never hardcoded default credentials) and refusing to run if a super-admin already exists.
- **Ongoing Admin Creation:** Only an authenticated `ADMIN` with `admin:manage_roles` (and `isSuperAdmin`) can provision additional admin accounts via `POST /api/admin/users/provision`.
