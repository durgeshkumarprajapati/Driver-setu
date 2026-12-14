# DriverSetu — External Provider Readiness Matrix

**Audit Date:** 2026-12-01  

| Provider | Current Implementation Status | Demo Classification | Prod Classification | Credentials & Config Required | Testing & Approval Required | Blocks Demo | Blocks Prod |
|---|---|---|---|---|---|---|---|
| **PostgreSQL 16 (Managed)** | **IMPLEMENTED & VERIFIED** (`@prisma/adapter-pg` + `pg`) | Required for demo | Required for prod | `DATABASE_URL` with SSL (`?sslmode=require`) | `npx prisma migrate deploy`, `/api/health` | **Yes** | **Yes** |
| **Upstash Redis REST** | **IMPLEMENTED BUT NOT FULLY VERIFIED** (`RedisRateLimiter`) | Required for serverless demo | Required for prod | `RATE_LIMIT_PROVIDER=redis`, `UPSTASH_REDIS_REST_URL`, `TOKEN` | Live rate-limit 429 test across serverless invocations | **Yes** | **Yes** |
| **AWS S3 / Cloudflare R2** | **IMPLEMENTED BUT NOT FULLY VERIFIED** (SigV4 `createS3PresignedUrl`) | Required for serverless demo | Required for prod | `STORAGE_PROVIDER=s3-private`, bucket, region, endpoint, IAM keys, CORS | Live KYC signed PUT/GET upload & private access test | **Yes** | **Yes** |
| **Google OAuth 2.0** | **IMPLEMENTED & VERIFIED** (PKCE + link/unlink) | Required (if OAuth demoed) | Required | `GOOGLE_CLIENT_ID`, `SECRET`, registered `GOOGLE_REDIRECT_URI` | Live login, callback & account linking on domain | **Yes** | **Yes** |
| **Razorpay** | **IMPLEMENTED & VERIFIED** (`test` mode + HMAC webhooks) | Optional / Test mode only | Required (`live` mode) | `RAZORPAY_MODE=live`, `PAYMENT_PROVIDER=razorpay`, live keys & webhook secret | Test checkout/refund (demo); live KYC/CA approval + ₹1 live test (prod) | No | **Yes** |
| **Web Push (`web-push`)** | **IMPLEMENTED BUT NOT FULLY VERIFIED** | Optional for demo | Optional / Recommended | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` + migration | Subscribe + `/api/push/test` on HTTPS browser | No | No |
| **SMTP / Transactional Email** | **PARTIALLY IMPLEMENTED** (`channel-adapter.ts` returns `UNSUPPORTED`) | Optional (`test` provider) | Required | Implement SMTP/HTTPS adapter + `SMTP_URL` / provider API key | Real password reset, email verification & receipt test | No | **Yes** |
| **SMS & DLT** | **PARTIALLY IMPLEMENTED** (stubbed `UNSUPPORTED`) | Optional (`test` OTP) | Required | DLT Entity ID, approved templates, `SMS_API_KEY`, adapter code | Live OTP delivery & rate-limit test | No | **Yes** |
| **WhatsApp Business API** | **PARTIALLY IMPLEMENTED** (stubbed `UNSUPPORTED`) | Not required | Optional / Business decision | Meta/BSP WABA approval, templates, `WHATSAPP_API_KEY`, adapter code | Template delivery test | No | No (unless enabled) |
| **Driver Verification (Aadhaar/DigiLocker/PCC/RTO)** | **NOT IMPLEMENTED** | Blocked (`OBD-05`, `OBD-06`) | Required (per legal SOP) | Licensed KUA/ASA, PCC/Parivahan vendor contracts & keys | Legal/compliance approval + vendor sandbox/prod tests | No | **Yes** |
| **Driver Payout Gateway (RazorpayX/Cashfree)** | **PARTIALLY IMPLEMENTED** (`DriverPayout` schema only) | Blocked (`OBD-03`) | Required | `OBD-01`, `OBD-03` CA sign-off, RazorpayX/Cashfree approval | Live settlement & webhook reconciliation test | No | **Yes** |
| **Maps / Geocoding / Live GPS** | **NOT IMPLEMENTED** | Blocked (`OBD-08`) | Deferred (`OBD-08`) | Driver consent, privacy policy, Maps API key | Product/legal sign-off (`OBD-08`) | No | No (deferred) |
