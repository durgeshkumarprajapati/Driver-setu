# DriverSetu — Google OAuth API Reference (Phase 7)

| Method | Endpoint | Auth / Guard | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/auth/google` | Public (rate-limited) | Initiates Google OAuth PKCE S256 sign-in; sets `ds_oauth_bind` cookie & redirects |
| `GET` | `/api/auth/google/callback` | State + Nonce + `ds_oauth_bind` | Validates callback, verifies ID token, issues `ds_session` or links account |
| `GET` | `/api/auth/google/link` | `identity:read:self` | Returns `{ linked, providerEmail }` |
| `POST` | `/api/auth/google/link` | `identity:update:self` | Initiates authenticated Google account linking |
| `DELETE` | `/api/auth/google/link` | `identity:update:self` | Unlinks Google account (requires alternative login method) |
