# DriverSetu — Post-Phase-10 Production Readiness & External Integrations Audit

**Audit Date:** 2026-11-27

---

## 1. Vercel Hobby vs. Commercial Hosting
- **Vercel Hobby (Free Plan):** Strictly permitted for **personal, non-commercial evaluation and demo only**.
- **Commercial Launch Requirement:** Operating DriverSetu as a commercial marketplace requires **Vercel Pro** or an equivalent commercial hosting platform.
- Live deployment to Vercel was **not** executed in this audit (no `vercel` CLI/token configured).

## 2. External Integrations Classification

| Integration | Status Classification | Evidence & Notes |
| :--- | :--- | :--- |
| **PostgreSQL 16 (Prisma 7)** | Working and independently verified | Local Docker Postgres 16 migrated cleanly across 10 migrations; 68/68 Vitest + 29/29 E2E verified. |
| **Razorpay Payments** | Implemented but only test-mode | `RazorpayProvider` + HMAC webhook verification + `TestPaymentProvider`; requires `RAZORPAY_MODE=live` & live keys. |
| **Google OAuth 2.0** | Implemented; requires runtime URL alignment | PKCE S256 + JWKS verified in tests; live browser flow requires `GOOGLE_CLIENT_ID`/`SECRET` & matching `GOOGLE_REDIRECT_URI` port. |
| **Private Object Storage (KYC)** | Implemented as metadata contract (`local-private`); provider not configured | `src/shared/storage/index.ts` validates MIME/size & keys; requires S3/R2 signed URL adapter for binary storage. |
| **Email (`EMAIL_PROVIDER`)** | Implemented but credentials unavailable (`UNSUPPORTED` in notifications) | Requires `SMTP_URL` / SES / Resend credentials. |
| **SMS & Indian DLT** | Provider not configured (`UNSUPPORTED` in notifications) | Requires `SMS_API_KEY` and TRAI DLT entity/template registration. |
| **WhatsApp & Web Push** | Provider not configured (`UNSUPPORTED` in notifications) | Requires `WHATSAPP_API_KEY` / VAPID keys & push subscription table. |
| **Distributed Rate Limiting** | Provider not configured (`memory` active) | Requires Redis/Upstash (`RATE_LIMIT_PROVIDER=redis`) for multi-instance serverless. |
| **Aadhaar / Police / RTO APIs** | Not implemented — requires legal/compliance approval | Blocked by `OBD-05` & `OBD-06`. |
| **Maps & Geocoding** | Not implemented | Text addresses + PIN codes used; Google Maps/Mappls API not yet integrated. |

## 3. Unresolved Business Decisions (`docs/OPEN_BUSINESS_DECISIONS.md`)
- **Commercial Launch Blockers:** `OBD-01` (5% vs 15% commission), `OBD-02` (final pricing/packages), `OBD-03` (GST/TDS with Indian CA), `OBD-09` (cancellation/surge policies).
- **Feature-Specific Blockers:** `OBD-05` (Aadhaar/DigiLocker), `OBD-06` (Police/RTO), `OBD-07` (24×7 helpline), `OBD-08` (Live Fleet Monitor).
