# DriverSetu — Google Account Linking Policy (Phase 7)

1. **External Identity Binding:** `UserOAuthAccount` enforces `@@unique([provider, providerSubject])` (Google's immutable `sub` claim) and `@@unique([userId, provider])`.
2. **No Email-Based Auto-Linking (Account Takeover Prevention):**
   - If an unauthenticated user signs in with Google and `normalizedEmail` matches an existing `User` that has no `UserOAuthAccount`, DriverSetu **rejects** the login (`ConflictError` → `/login?oauthError=account_exists_link_required`) and logs `OAUTH_LOGIN_FAILED`.
   - The user must sign in via their existing password or `+91` OTP and explicitly link Google from their authenticated Customer Profile.
3. **New Google Customer Registration:** Creates `User` (`status: ACTIVE`, `emailVerifiedAt: now()`, `mobileNumber: null`), `UserRoleAssignment(CUSTOMER)`, `CustomerProfile`, and `UserOAuthAccount`. Never creates `ADMIN` or `DRIVER` accounts.
4. **Safe Unlinking:** `DELETE /api/auth/google/link` requires that the user has either a `passwordHash` or `mobileVerifiedAt` so they cannot lock themselves out.
