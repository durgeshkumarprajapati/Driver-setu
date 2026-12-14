# DriverSetu — Google Cloud Console Setup Guide

## 1. Required Server-Side Environment Variables
- `GOOGLE_OAUTH_PROVIDER`: `google` (or `test` for isolated automated tests)
- `GOOGLE_CLIENT_ID`: OAuth 2.0 Web Application Client ID (server-side only)
- `GOOGLE_CLIENT_SECRET`: OAuth 2.0 Client Secret (server-side only, never `NEXT_PUBLIC_*`)
- `GOOGLE_REDIRECT_URI`: Exact callback URL matching Google Cloud Console:
  - Local dev: `http://localhost:3000/api/auth/google/callback`
  - Vercel/Prod: `https://<your-domain>/api/auth/google/callback`

## 2. Google Cloud Console Configuration
1. **OAuth Consent Screen:** Configure App Name (`DriverSetu`), User Support Email, and Scopes (`openid`, `email`, `profile`).
2. **Authorized JavaScript Origins:** Add `http://localhost:3000` and your production/staging origin.
3. **Authorized Redirect URIs:** Add `http://localhost:3000/api/auth/google/callback` and `https://<your-domain>/api/auth/google/callback`.
