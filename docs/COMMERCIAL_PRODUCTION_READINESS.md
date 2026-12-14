# DriverSetu — Commercial Production Readiness

**Audit Date:** 2026-12-01  
**Target:** Commercial India Marketplace Launch  

---

## 1. Open Business Decisions (`OBD-01` through `OBD-09`)
Per `docs/OPEN_BUSINESS_DECISIONS.md`, **all 9 decisions remain unresolved**:

| ID | Area | Owner | Technical Dependency & Impact | Blocks Prod? |
|---|---|---|---|---|
| **OBD-01** | Platform Commission (`5%` vs `15%`) | Business / Finance | Stored as `pricing.demo.platform_commission_bps`; blocks final commission & settlement rules | **Yes** |
| **OBD-02** | Hourly/Half-day/Full-day/Outstation Pricing | Business / Operations | Admin pricing tables exist; requires approved commercial tariff schedule | **Yes** |
| **OBD-03** | GST, SAC & TDS Compliance (194C/194O) | Finance / Indian CA | Blocks tax invoices, GST calculation, and driver payout compliance | **Yes** |
| **OBD-04** | City Availability & Driver Counts | Product / Marketing | Remove `(Demo)` labels & placeholder counts only when real supply exists | **Yes** |
| **OBD-05** | Aadhaar / DigiLocker KYC Verification | Legal / Compliance | Requires licensed KUA/ASA or KYC vendor contract + API integration | **Yes** |
| **OBD-06** | Police PCC & RTO/Parivahan Verification | Legal / Operations | Requires state PCC / Parivahan vendor API & operational SOP | **Yes** |
| **OBD-07** | 24×7 Helpline & SOS Policy | Operations | Do not advertise 24×7 phone support until telephony & SLAs are staffed | **Yes** |
| **OBD-08** | Live Fleet & Trip GPS Monitor | Product / Legal | Deferred; requires driver location consent, privacy policy & retention rules | No (if deferred) |
| **OBD-09** | Cancellation, Refund & Surge Rules | Business / Legal | Requires consumer-protection compliant fee/surge policy in Admin config | **Yes** |

## 2. Payments & Financial Operations
- **Razorpay Live Mode:** Requires `RAZORPAY_MODE=live`, `PAYMENT_PROVIDER=razorpay`, live merchant keys, and verified live webhook endpoint.
- **Driver Payouts (`DriverPayout`):** Schema & read-only history exist, but live payout execution (`RazorpayX` / `Cashfree`) is **NOT IMPLEMENTED** and **BLOCKED** by `OBD-01`, `OBD-03`, and vendor onboarding.
- **GST Invoices & TDS:** **NOT IMPLEMENTED** (blocked on `OBD-03` CA sign-off).

## 3. Compliance, Privacy & Legal (Requires Qualified Legal Counsel)
- **Technical Controls Verified:** Private S3/R2 signed URLs (`120s` TTL), Argon2id, opaque sessions, RBAC, audit logs, no card/PAN/CVV/UPI storage.
- **Legal/Policy Gaps (Non-Technical):** Terms & Conditions, Privacy Policy (India DPDP Act alignment), Refund & Cancellation Policy, Driver Consent & Document Retention/Deletion workflows, Incident Response & Breach Notification SOP.

## 4. Commercial Infrastructure & Operations
- **Hosting:** Must use **Vercel Pro** or another commercially permitted hosting platform (Vercel Hobby is prohibited for commercial use).
- **Mandatory Managed Services:** Managed PostgreSQL 16 with automated PITR backups & tested restores, Upstash Redis (`RATE_LIMIT_PROVIDER=redis`, enforced by `getEnv()`), Private S3/R2 bucket with lifecycle/backup rules, error tracking (e.g., Sentry) & log retention, uptime monitoring on `/api/health`.
- **External Communications:** Real SMTP/transactional email, DLT-registered Indian SMS OTP/alerts, and WhatsApp Business API (if enabled).
- **Localization & UI:** Complete translations for all 11 locales (especially the 8 locales currently at 95% English) with native review, and Stitch UI / full responsive sign-off.
