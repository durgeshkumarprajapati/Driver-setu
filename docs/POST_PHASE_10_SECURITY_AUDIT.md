# DriverSetu — Post-Phase-10 Security Audit

**Audit Date:** 2026-11-27  
**Scope:** Full repository (`src/`, `prisma/`, `public/`, `next.config.ts`, dependencies)  
**Methodology:** Static inspection of auth, RBAC, API routes, session/cookie handling, cryptographic primitives, PWA caching, logging, and `npm audit --omit=dev`.

---

## 1. Authentication, Sessions & Cryptography
- **Passwords (`src/modules/identity/`):** Argon2id hashing; raw passwords and hashes are never returned in DTOs or logs.
- **Sessions (`src/modules/identity/infrastructure/http.ts`):** Opaque tokens stored as SHA-256 `tokenHash` in PostgreSQL `Session`; cookie configured with `httpOnly: true`, `sameSite: 'lax'`, `secure` in production.
- **Google OAuth 2.0 (`src/app/api/auth/google/callback/route.ts`):** PKCE S256, `jose` JWKS ID token verification, state replay protection, and `ds_oauth_bind` browser binding cookie.
- **Start/End Trip OTPs:** HMAC-SHA256 verification + AES-256-GCM customer-only decryption; `public/sw.js` explicitly excludes `/api/*`, `/customer`, `/driver`, and `/admin` from caching.

## 2. Authorization & RBAC
- Verified `requirePermission` / `requireAuthenticatedUser` / `verifyWebhookSignature` coverage across all protected API routes (`123` permission/auth checks across `src/app/api/`).
- Ownership checks verified in repositories for customer vehicles, locations, bookings, trips, payments, disputes, reviews, notifications, and driver performance.

## 3. Ranked Security Findings

| Severity | Finding | Evidence / File Path | Recommendation |
| :--- | :--- | :--- | :--- |
| **High** | Single-instance in-memory rate limiter is not shared across serverless instances | `src/modules/identity/infrastructure/rate-limit/rate-limiter.ts` (`InMemoryRateLimiter`) | Provision Redis/Upstash (`RATE_LIMIT_PROVIDER=redis`) before multi-instance production launch. |
| **Medium** | Phase 2 `/api/auth/*` & `/api/admin/users/*` routes omit explicit `Cache-Control: no-store` header | `src/app/api/auth/login/password/route.ts`, `src/app/api/auth/me/route.ts`, `src/app/api/admin/users/provision/route.ts` | Add `Cache-Control: no-store` consistently across all auth and admin responses. |
| **Medium** | No explicit `Origin`/`Referer` verification on state-changing routes (relies solely on `SameSite=Lax`) | `src/app/api/**` | Add defense-in-depth `Origin` validation for `POST`/`PATCH`/`DELETE` routes in Phase 11 hardening. |
| **Medium** | Rate limiting missing on several admin/mutation endpoints (`disputes`, `reviews`, `offers`, `refund`) | `src/app/api/admin/disputes/*`, `src/app/api/admin/offers/*`, `src/app/api/payments/[paymentId]/refund/route.ts` | Apply `getRateLimiter().consume(...)` uniformly to all mutation endpoints. |
| **Low** | Missing `Content-Security-Policy` (CSP) HTTP header | `next.config.ts` | Add a strict CSP header compatible with Razorpay checkout and Google fonts/OAuth. |
| **Low** | 3 transitive High vulnerabilities in Prisma CLI toolchain (`effect` ReDoS `GHSA-7589-6fvf-x4pw`) | `npm audit --omit=dev` (257 prod deps, 755 total) | Track upstream Prisma 7.x patch; no runtime browser exposure identified. |

## 4. Verification & Limitations
- Verified via `tsc --noEmit` (0 errors), `eslint .` (0 errors), `vitest run` (21/21 files, 68/68 tests), and `playwright test` (29/29 E2E tests).
- Live penetration testing against a deployed Vercel/cloud environment was not executed.
