# DriverSetu — Customer Profile Rules (Phase 3)

## 1. Model Ownership (`User` vs `CustomerProfile`)
- **`User`:** `fullName`, `email` / `normalizedEmail`, `mobileNumber` / `normalizedMobile`, `emailVerifiedAt`, `mobileVerifiedAt`, `preferredLocale`, `status`.
- **`CustomerProfile`:** `defaultCity`, `profilePhotoKey` (private storage reference only).

## 2. Business & Security Rules
1. **No Mass Assignment:** `updateCustomerProfileSchema` uses `.strict()` and rejects `role`, `status`, `userId`, `emailVerifiedAt`, or `mobileVerifiedAt`.
2. **Verification Reset:** Updating `email` or `mobileNumber` to a new value automatically resets `emailVerifiedAt` or `mobileVerifiedAt` to `null`.
3. **Profile Completion (`calculateProfileCompletion`):** Evaluates 6 criteria (`fullName`, `mobileVerified`, `email`, `emailVerified`, `defaultCity`, `savedLocation`) to compute `percentage` (0–100) and `isBasicComplete`.
4. **Private Photo Reference:** `profilePhotoKey` accepts only `private/profile-photo/<id>/<uuid>.<ext>` keys—never raw binary data or public URLs.
