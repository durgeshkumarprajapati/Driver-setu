# DriverSetu — Session Management Policy (Phase 2)

## 1. Session Token Format & Storage
- **Opaque Token:** 32 cryptographically random bytes (`crypto.randomBytes(32)`) encoded as `base64url` (~43 chars).
- **Database Storage:** Only `SHA-256(token)` is stored in `Session.tokenHash`. Raw session tokens are never stored in the database or logged.

## 2. Cookie Configuration (`ds_session`)
| Attribute | Value | Rationale |
| :--- | :--- | :--- |
| `httpOnly` | `true` | Blocks JavaScript `document.cookie` access (XSS mitigation) |
| `secure` | `true` in production (`NODE_ENV === 'production'`) | Enforces HTTPS transport |
| `sameSite` | `'lax'` | Protects state-changing requests against CSRF while allowing top-level navigation |
| `path` | `'/'` | Available across all localized portals and `/api/*` |

## 3. Lifetime, Sliding Renewal & Concurrency
- **Absolute TTL:** 7 days (`SESSION_TTL_DAYS`, configurable).
- **Sliding Renewal:** When a valid session has less than 50% of its TTL remaining, `expiresAt` is extended on the server and the cookie `Expires` is refreshed.
- **Concurrent Sessions:** Multiple devices are supported; each login creates a distinct `Session` row with `userAgent` and `ipAddress` metadata.

## 4. Revocation & Session Fixation Protection
- **Fresh Token on Login:** Every authentication event mints a brand-new `Session` row and token (no pre-auth session IDs are ever promoted).
- **Single-Session Logout:** `POST /api/auth/logout` sets `revokedAt = now()` on the current session and clears `ds_session`.
- **Logout All Devices:** `POST /api/auth/logout-all` sets `revokedAt = now()` on all active sessions for `session.userId`.
- **Automatic Revocation:** Password reset, account suspension, and role revocation automatically revoke active sessions.
