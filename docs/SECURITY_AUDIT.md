# DriverSetu — Security Audit

## 1. Authentication, Sessions & RBAC
- Custom PostgreSQL-backed opaque sessions (`SESSION_SECRET` >= 32 chars), Argon2id password hashing, and centralized `requirePermission` guards across every API route.
- Added permissions (`notification:read_own`, `dispute:create_own`, `dispute:read_own`, `dispute:manage_all`, `review:create_own`, `review:moderate_all`, `offer:manage_all`, `audit:read_all`) verified via E2E unauthenticated (`401`) and cross-role (`403`) tests.
- Google OAuth 2.0 preserves PKCE S256, state replay protection, and `ds_oauth_bind` browser binding.

## 2. Data Isolation & Input Validation
- Every mutation API validates payloads with strict Zod `.strict()` schemas (`validateInput`).
- Notifications, vehicles, saved locations, disputes, and reviews enforce server-side ownership (`recipientUserId` / `customerUserId` / `driverProfile.userId`).
- Private KYC documents store only masked document numbers and non-public storage keys (`private/...`).
- All authenticated API responses set `Cache-Control: no-store`.
- HTTP security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, production `HSTS`) are enforced globally in `next.config.ts`.

## 3. Dependency Vulnerability Scan (`npm audit --omit=dev`)
- Total production dependencies scanned: 257 (`755` total).
- Reported vulnerabilities: **3 high** (`effect` ReDoS `GHSA-7589-6fvf-x4pw`, pulled transitively by `@prisma/config` / `prisma` CLI; zero critical/moderate/low vulnerabilities). No runtime application exploit path is exposed to browser requests.
