# Complete Security & Regression Audit
Audit date 2026-11-27. Evidence basis: static inspection plus the commands listed in COMPLETE_APPLICATION_TEST_REPORT.md. No browser or database verification was possible in this run.

## Dependency audit (actual runs)
`npm audit` and `npm audit --omit=dev`: **4 high** findings, one chain: `effect` (GHSA-7589-6fvf-x4pw, ReDoS in Schema.TemplateLiteral regex) -> @prisma/config -> prisma -> @prisma/client. "No fix available". Impact: effect is pulled in by Prisma's config/CLI layer; the app code does not call Schema.TemplateLiteral, and exploitation needs attacker-controlled schema input, so runtime exposure is judged low (reasoned, not tested). It is listed under --omit=dev because @prisma/client is a runtime dependency. Not force-upgraded (npm's suggested fix would be a breaking Prisma downgrade). Re-check when Prisma ships a fixed effect.

## Runtime security evidence (tests run by owner against real DB)
PASS: 401 JSON (no redirect) for unauthenticated APIs; 403 for wrong-role access (customer->admin/driver/earnings/KYC, driver->customer); CSP headers, no-store on auth/admin APIs, CSRF origin check (phase11 e2e); RBAC on admin users and signed KYC upload/download URL endpoints; invalid Razorpay webhook signature rejected and webhook replay idempotent; OAuth state replay and browser mismatch rejected, no email auto-link takeover; OTP reuse/lockout; session revocation on logout, password reset and suspension; DB exclusion/unique constraints and serializable retry exercised; private KYC doc with masked reference; trip OTPs not stored offline.
NOT VERIFIED: rate limiting under load, Secure/HttpOnly cookie flags in production, PKCE against real Google, secrets/log redaction review, deployment headers on a real host.
No security protection was weakened. Changes made: i18n keys, one test locator, one new unit test.
