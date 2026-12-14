# DriverSetu — Remaining Implementation Tasks

**Audit Date:** 2026-12-01  

---

## Summary of All Remaining Work (Pre-Approval Backlog)

| ID | Task | Status | Priority | Complexity | Blocks Demo | Blocks Prod |
|---|---|---|---|---|---|---|
| **REM-01** | Fix Vitest `next/navigation` ESM resolution for 12 integration suites | **BLOCKED** | P0 | Low | Yes | Yes |
| **REM-02** | Apply migration `20261130120000_add_push_subscriptions` & verify `prisma migrate status` | **CONFIGURATION REQUIRED** | P0 | Low | Yes | Yes |
| **REM-03** | Provision Managed PostgreSQL, Upstash Redis, and Private S3/R2 Bucket | **EXTERNAL PROVIDER REQUIRED** | P0 | Medium | Yes | Yes |
| **REM-04** | Configure Deployment Env Vars (`SESSION_SECRET`, `NEXT_PUBLIC_APP_URL`, `GOOGLE_REDIRECT_URI`, Razorpay Test) | **CONFIGURATION REQUIRED** | P0 | Low | Yes | Yes |
| **REM-05** | Re-run Full Playwright E2E + `SWEEP=1` Responsive & Urdu RTL Verification on Fresh Build | **IMPLEMENTED BUT NOT FULLY VERIFIED** | P0 | Medium | Yes | Yes |
| **REM-06** | Complete 11-Locale Translations (`bn, gu, kn, ml, mr, or, ta, te` 95% English; `hi, ur` 27% English) + Native Review | **PARTIALLY IMPLEMENTED** | P1 | High | Partial | Yes |
| **REM-07** | Align Driver Dashboard UI to Stitch p.9 & Verify AdminShell + Customer Payments in Browser | **PARTIALLY IMPLEMENTED** | P1 | Medium | No | Yes |
| **REM-08** | Implement Transactional Email Adapter (`EMAIL_PROVIDER=smtp`) | **PARTIALLY IMPLEMENTED** | P1 | Medium | No | Yes |
| **REM-09** | Implement Phase 13 Async Support Center (pending explicit approval; no 24×7 claims) | **NOT IMPLEMENTED** | P1 | Medium | No | Recommended |
| **REM-10** | Integrate DLT SMS + WhatsApp Business Providers for OTP & Alerts | **EXTERNAL PROVIDER REQUIRED** | P1 | High | No | Yes |
| **REM-11** | Resolve `OBD-01` through `OBD-09` (Pricing, Commission, GST/TDS, KYC Vendors, Policies) | **BUSINESS DECISION REQUIRED** | P0 (Prod) | High | No | Yes |
| **REM-12** | Integrate Live Driver Payout Gateway (`RazorpayX`/`Cashfree`) after `OBD-03` | **BLOCKED** | P0 (Prod) | High | No | Yes |
| **REM-13** | Legal/Privacy Policies (ToS, Privacy, Refund/Cancellation, DPDP Act compliance) & Commercial Hosting (Vercel Pro+) | **BUSINESS DECISION REQUIRED** | P0 (Prod) | High | No | Yes |
| **REM-14** | Dependency Audit Remediation (`cross-spawn` fix via `npm audit fix`; monitor `effect`/`prisma` advisory) | **CONFIGURATION REQUIRED** | P1 | Low | No | Yes |
