# DriverSetu — Google OAuth 2.0 Architecture (Phase 7)

## 1. Flow Overview
DriverSetu implements **Google OAuth 2.0 Authorization Code Flow with PKCE (S256)** inside the existing `src/modules/identity/` domain, issuing standard DriverSetu opaque `ds_session` cookies (no separate Google-only session system).

- **Components:**
  - `src/modules/identity/domain/oauth.ts`: PKCE S256 generation (`generatePkcePair`) and strict claim validation (`assertValidGoogleIdentityClaims`).
  - `src/modules/identity/infrastructure/oauth/google-oauth-provider.ts`: `LiveGoogleOAuthProvider` (exchanges code via `oauth2.googleapis.com/token` and cryptographically verifies the Google ID token via `jose` + `https://www.googleapis.com/oauth2/v3/certs` JWKS) and isolated `TestGoogleOAuthProvider`.
  - `src/modules/identity/application/oauth-service.ts`: `initiateGoogleOAuthFlow`, `handleGoogleOAuthCallback`, `getLinkedGoogleAccount`, `unlinkGoogleAccount`.
- **No Unnecessary Token Storage:** Google access and refresh tokens are **not** stored in PostgreSQL; only `UserOAuthAccount` (`provider`, `providerSubject`, `providerEmail`, `providerEmailVerified`) is persisted.
