# DriverSetu — Production Readiness Assessment

## 1. Implemented and Verified
- Core identity, opaque sessions, Argon2id, RBAC, Google OAuth 2.0, Customer profiles/locations/preferences/vehicles, Driver discovery/availability/KYC, Booking lifecycle, Trip Start/End OTP verification, Razorpay test-mode payments/webhooks/refunds, In-App Notifications, Disputes & Reviews, Offers & Coupons, Unified Audit Logs, PWA shell & offline safety, 11 locales + Urdu RTL.
- Verified with `npx prisma validate`, `tsc --noEmit`, `eslint .`, Vitest (`19` files, `64` tests), `next build` (`328` static pages), and Playwright E2E (`25` tests).

## 2. Implemented but Requiring External Credentials
- **External Notification Channels:** Email (`SMTP_URL`), SMS (`SMS_API_KEY` + DLT templates), WhatsApp (`WHATSAPP_API_KEY`), Web Push (`VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`).
- **Live Payments:** Razorpay Live Keys (`RAZORPAY_MODE=live`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`).
- **Distributed Rate Limiting & Private Object Storage:** Redis/Upstash (`RATE_LIMIT_PROVIDER=redis`) and S3/R2 signed-URL object storage (`STORAGE_PROVIDER`).

## 3. Requiring Manual Configuration & Hosting Notice
- **Vercel Hobby Non-Commercial Limit:** Vercel Hobby (Free Plan) is strictly for **non-commercial evaluation/demo**. Commercial operations require **Vercel Pro** or a commercially licensed platform.
- Live Vercel deployment was not executed in this environment (no `vercel` CLI/token configured).

## 4. Requiring Business & Legal Approval (`OPEN_BUSINESS_DECISIONS.md`)
- `OBD-01` (5% vs 15% commission), `OBD-02` (final hourly/outstation rates), `OBD-03` (GST/TDS with Indian CA), `OBD-05/06` (UIDAI/DigiLocker/Police/RTO vendor contracts), `OBD-07` (24×7 helpline SLAs), `OBD-09` (cancellation/surge policies).

## 5. Outside Approved Scope / Later Phase
- `OBD-08`: Live Fleet & Trip GPS Monitor (deferred pending driver consent & privacy policy).
