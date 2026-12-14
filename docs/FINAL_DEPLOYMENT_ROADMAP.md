# DriverSetu — Prioritized Deployment Roadmap

**Audit Date:** 2026-12-01  
**Status:** Awaiting User Review & Approval Before Execution  

---

## Milestone 1 — Application Stability (Before Any Deployment)

| Task | Priority | Complexity | Dependencies | Expected Result & Acceptance Criteria | Verification | Deployment Impact |
|---|---|---|---|---|---|---|
| **M1.1** Fix Vitest `next/navigation` ESM resolution | P0 | Low | PostgreSQL 16 | All 16 unit + 12 integration suites load and execute cleanly | `npm test` (28/28 files pass) | Blocks Demo & Prod |
| **M1.2** Apply pending migration `20261130120000_add_push_subscriptions` | P0 | Low | PostgreSQL 16 | `prisma migrate status` reports 0 pending migrations | `npx prisma migrate deploy && npx prisma migrate status` | Blocks Demo & Prod |
| **M1.3** Remediate `cross-spawn` vulnerability | P1 | Low | None | `npm audit --omit=dev` shows 0 critical findings (`effect`/`prisma` documented) | `npm audit --omit=dev` | Hardening |
| **M1.4** Re-run full Playwright E2E on fresh build | P0 | Low | M1.1, M1.2 | 50/50 non-sweep E2E tests pass | `npm run build && npx playwright test` | Blocks Demo & Prod |

## Milestone 2 — Demo / Staging Infrastructure

| Task | Priority | Complexity | Dependencies | Expected Result & Acceptance Criteria | Verification | Deployment Impact |
|---|---|---|---|---|---|---|
| **M2.1** Provision Managed PostgreSQL 16 (SSL) | P0 | Low | None | Managed DB reachable with SSL; `migrate deploy` & `db seed` succeed | `npx prisma migrate status` & `/api/health` | Blocks Demo |
| **M2.2** Provision Upstash Redis REST (`RATE_LIMIT_PROVIDER=redis`) | P0 | Low | None | Distributed rate limiting active across serverless invocations | `POST /api/auth/otp/request` rate-limit 429 check | Blocks Demo |
| **M2.3** Provision Private S3 or Cloudflare R2 (`STORAGE_PROVIDER=s3-private`) | P0 | Medium | None | Signed PUT/GET KYC URLs work; public URL access denied | Upload & admin preview in `/driver/kyc` & `/admin/kyc` | Blocks Demo |
| **M2.4** Configure Staging Env Vars, HTTPS Domain & Google OAuth | P0 | Low | M2.1–M2.3 | Strong `SESSION_SECRET`, `NEXT_PUBLIC_APP_URL`, `GOOGLE_REDIRECT_URI`, `RAZORPAY_MODE=test` | Google OAuth login & `/api/health` | Blocks Demo |
| **M2.5** Deploy to Non-Commercial Hosting (Vercel Hobby for evaluation only) | P0 | Low | M2.1–M2.4 | Live staging URL serving `next build` | `GET https://<domain>/api/health` -> `200` | Demo Launch |

## Milestone 3 — Demo / Staging Functional Verification

| Task | Priority | Complexity | Dependencies | Expected Result & Acceptance Criteria | Verification | Deployment Impact |
|---|---|---|---|---|---|---|
| **M3.1** Execute Full Post-Deployment E2E & Manual Smoke Matrix | P0 | Medium | M2.5 | Customer, Driver, Admin, Booking, Trip OTP, Test Payment/Refund, KYC & Notifications verified on live staging | Post-deploy checklist pass | Demo Sign-Off |
| **M3.2** Re-run `SWEEP=1` Responsive & Urdu RTL Audit | P1 | Medium | M2.5 | 0 hard defects across `375×812`, `390×844`, `768×1024`, `1366×768`, `1440×900`, landscape, 200% zoom, and `/ur` | `SWEEP=1 npx playwright test responsive-sweep` | Demo Sign-Off |

## Milestone 4 — Remaining Product Completion

| Task | Priority | Complexity | Dependencies | Expected Result & Acceptance Criteria | Verification | Deployment Impact |
|---|---|---|---|---|---|---|
| **M4.1** Complete 11-Locale Translations + Native Review | P1 | High | Approved UI copy | All 812 keys genuinely translated across `hi, bn, mr, te, ta, gu, ur, kn, or, ml` | Translation audit <1% English fallback + `i18n-key-usage.test.ts` | Blocks Prod |
| **M4.2** Align Driver Dashboard to Stitch p.9 & Verify AdminShell/Payments | P1 | Medium | Design sign-off | Driver, Admin & Customer Payments match Stitch designs and pass responsive sweep | Visual QA + `SWEEP=1` | Blocks Prod |
| **M4.3** Implement Phase 13 Async Support Center (only after explicit approval) | P1 | Medium | User approval | Persisted customer ticket queue & admin triage without 24×7 claims (`OBD-07`) | Unit + integration + E2E tests | Recommended for Prod |

## Milestone 5 — Commercial Production Readiness

| Task | Priority | Complexity | Dependencies | Expected Result & Acceptance Criteria | Verification | Deployment Impact |
|---|---|---|---|---|---|---|
| **M5.1** Resolve `OBD-01`–`OBD-09` & Legal/Compliance Policies | P0 | High | Business, CA, Legal | Signed-off commission, pricing, GST/TDS, KYC vendors, ToS/Privacy/DPDP, refund & helpline SLAs | Stakeholder sign-off | Blocks Prod |
| **M5.2** Implement Transactional Email (`SMTP`), DLT SMS & WhatsApp Adapters | P0 | High | Vendor contracts | Real OTP, password reset, email verification & booking alerts verified | Live sandbox/prod delivery tests | Blocks Prod |
| **M5.3** Integrate Live Razorpay (`RAZORPAY_MODE=live`) & Driver Payout Gateway | P0 | High | M5.1 | Live checkout, webhooks, GST/TDS ledger, and driver payouts verified | Controlled ₹1 live E2E + reconciliation | Blocks Prod |
| **M5.4** Commercial Hosting (Vercel Pro+), Monitoring, Backups & Final Security Audit | P0 | Medium | M5.1–M5.3 | Commercial license, PITR backup/restore drill, Sentry/log retention, uptime alerts, final pen-test | Production readiness sign-off | Prod Launch |
