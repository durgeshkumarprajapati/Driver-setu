# DriverSetu — Google OAuth Security Controls (Phase 7)

1. **PKCE (S256):** `codeVerifier` is generated with 32 CSPRNG bytes and stored server-side in `OAuthStateChallenge`; `code_challenge_method=S256` is sent to Google.
2. **State, Nonce & Browser Binding:**
   - `state` and `nonce` are 32-byte CSPRNG tokens stored hashed (`SHA-256`) in `OAuthStateChallenge` with a 10-minute expiry.
   - `ds_oauth_bind` (`HttpOnly`, `SameSite=Lax`, `Secure` in production) binds the callback to the exact initiating browser session.
   - `OAuthStateChallenge` is consumed atomically (`consumedAt = now()`) in a `Serializable` transaction to prevent replay and CSRF.
3. **Cryptographic ID Token Verification:** `jose` verifies signature against Google's JWKS, `issuer` (`https://accounts.google.com` / `accounts.google.com`), `audience` (`GOOGLE_CLIENT_ID`), `exp`, `iat`, `nonce`, `sub`, and `email_verified === true`.
4. **No Open Redirects:** Redirect destinations are validated against `SUPPORTED_LOCALES` and application-owned paths (`/customer`, `/login`).
5. **No Token/Secret Logging:** Authorization codes, ID tokens, `codeVerifier`, and `GOOGLE_CLIENT_SECRET` are never logged or sent to client JavaScript.
