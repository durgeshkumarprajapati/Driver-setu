# DriverSetu Go-Live Checklist

Do the steps in order. Every command is copy-paste. Nothing here has been run against live Razorpay, MSG91, Brevo/Resend, Supabase Storage or Upstash by the people who wrote it: the automated tests use mocked HTTP. **Steps 9 and 10 are how you prove the live providers work.**

Legend: `<domain>` = your real https domain, for example `app.driversetu.in`.

---

## 0. Before you start

- A Vercel project connected to the repo, and a Supabase project (see `docs/DriverSetu_Vercel_Supabase_Guide.html`, Parts A to E).
- Business documents ready for Razorpay KYC (PAN, GST if registered, bank account, business proof) and for MSG91 DLT (company PAN, GST or incorporation proof, authorised-signatory letter).
- A domain you control (for the app and for email sending).
- Vercel plan: **Hobby is non-commercial and only allows cron jobs that run once a day.** Use Pro for a paid launch (see step 7).

## 1. Collect credentials (how to get each one)

### 1.1 Supabase: database and private file storage

1. Supabase Dashboard > your project > **Project Settings > Database > Connection string**. Copy the **Transaction pooler** string (port 6543) for Vercel (`DATABASE_URL`) and the **Session pooler** (port 5432) for running migrations from your computer.
2. **Project Settings > API (or Data API)**: copy **Project URL** (`https://xxxx.supabase.co`) into `SUPABASE_URL`.
3. Same page, **API keys**: copy the **service_role** key (the secret one, not `anon`) into `SUPABASE_SERVICE_ROLE_KEY`. It bypasses all access rules: server-only, never in a `NEXT_PUBLIC_*` variable, never in chat or screenshots.
4. **Storage > New bucket**: name `kyc-documents`, **leave "Public bucket" OFF** (private). KYC documents are served only through short-lived signed links to admins.
5. If you used another bucket name, set `SUPABASE_STORAGE_BUCKET` to it (default is `kyc-documents`).

### 1.2 Razorpay live

1. Razorpay Dashboard > complete **Account Activation / KYC** (business details, PAN, bank account, website). Live keys are not available until Razorpay approves it (a few days is normal).
2. Switch the dashboard toggle to **Live Mode**. **Account & Settings > API Keys > Generate Live Key.** Copy **Key Id** (`rzp_live_...`) into `RAZORPAY_KEY_ID` and **Key Secret** (shown once) into `RAZORPAY_KEY_SECRET`.
3. **Webhook** (after the first production deploy, step 6): **Account & Settings > Webhooks > Add New Webhook** (Live Mode).
   - Webhook URL: `https://<domain>/api/webhooks/razorpay`
   - Secret: invent a long random string (`openssl rand -hex 32`) and put the same value in `RAZORPAY_WEBHOOK_SECRET`.
   - Active events, tick exactly: `payment.captured`, `payment.failed`, `refund.processed`, `refund.failed`, `refund.created`.
4. Set `RAZORPAY_MODE=live` and `APP_ENVIRONMENT=production`. The app refuses to start a live-mode key in a non-production environment, a `rzp_test_` key in live mode, and a `rzp_live_` key in test mode.

How the app treats webhooks (so you can read the dashboard logs):

| Situation                                                                   | App answer                                                         | Why                                                                       |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Bad or missing signature                                                    | 401                                                                | Not from Razorpay.                                                        |
| Valid event, applied or already applied                                     | 200                                                                | Duplicates are harmless (de-duplicated by event id).                      |
| Unknown event type or unknown order or payment                              | 200 and a log line                                                 | Nothing to retry.                                                         |
| Amount or currency differs from what we expect                              | 200, no state change, error log `razorpay_webhook_amount_mismatch` | Retrying cannot fix it; alert on this log line.                           |
| `refund.processed` / `refund.failed` arrives before our refund row is saved | **503**                                                            | Razorpay retries (up to about 24 hours); the retry is processed normally. |
| Refund made directly in the Razorpay dashboard (not by the app)             | 200, error log `razorpay_webhook_refund_unmatched`                 | Reconcile by hand.                                                        |

### 1.3 MSG91 (SMS OTP, India)

1. Create an account at msg91.com and complete KYC.
2. **DLT registration** (mandatory in India): register your company as a Principal Entity on a telecom operator's DLT portal (Jio, Airtel, Vi, BSNL), then register a **Sender ID / header** (6 letters, e.g. `DRVSTU`) and an **OTP template** with the exact text, using `{#var#}` for the code. Link the DLT entity, header and template in MSG91 (**SMS > DLT**). Approval takes 1 to 7 days.
3. MSG91 > **SMS > Templates** (Flow): create a flow template for the approved DLT template. Note the variable name (the app uses `OTP` by default, set `MSG91_OTP_VARIABLE` if you named it differently). Copy the **Template ID** into `MSG91_OTP_TEMPLATE_ID`.
4. MSG91 > profile > **Authkey**: copy into `MSG91_AUTH_KEY`. Add SMS credit.
5. Set `OTP_PROVIDER=msg91`.

### 1.4 Email: Brevo or Resend

1. Pick one. Brevo: **SMTP & API > API Keys > Generate a new API key** into `BREVO_API_KEY`, `EMAIL_PROVIDER=brevo`. Resend: **API Keys > Create** into `RESEND_API_KEY`, `EMAIL_PROVIDER=resend`.
2. Add and verify your **sending domain** in the provider (Brevo: Senders, Domains & Dedicated IPs; Resend: Domains). Add the DNS records they show at your domain registrar:
   - **SPF** (TXT): include the provider, for example `v=spf1 include:spf.brevo.com ~all` (Resend shows its own value). Only one SPF record per domain: merge, do not duplicate.
   - **DKIM** (TXT or CNAME): copy exactly what the provider shows.
   - **DMARC** (TXT at `_dmarc.<domain>`): start with `v=DMARC1; p=none; rua=mailto:dmarc@<domain>`, move to `quarantine` after a few weeks of clean reports.
3. `EMAIL_FROM_ADDRESS=no-reply@<your-verified-domain>` (must be on the verified domain), `EMAIL_FROM_NAME=DriverSetu`.

### 1.5 Upstash Redis (rate limiter)

1. console.upstash.com > **Create Database** (Redis), region near your Vercel region (Mumbai if available), TLS on.
2. Database page > **REST API**: copy **UPSTASH_REDIS_REST_URL** and **UPSTASH_REDIS_REST_TOKEN**.
3. `RATE_LIMIT_PROVIDER=redis`. The app refuses the in-memory limiter in commercial production.

### 1.6 Web push (VAPID)

```bash
npx web-push generate-vapid-keys
```

Put the public key in `VAPID_PUBLIC_KEY`, the private key in `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT=mailto:support@<domain>`. Details: `docs/WEB_PUSH.md`.

### 1.7 Cron secret

```bash
openssl rand -hex 24
```

Put the output in `CRON_SECRET` (minimum 16 characters; without it the cron endpoints answer 503 and nothing expires).

## 2. Environment variables for Vercel

Vercel > Project > **Settings > Environment Variables** > scope **Production** (add the same to Preview only if you want previews to behave like production; usually you do not). Redeploy after changing any value.

| Variable                                                                                                                                                                                              | Value                                                                                                                                                                                                             | Required                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `APP_ENVIRONMENT`                                                                                                                                                                                     | `production`                                                                                                                                                                                                      | yes                      |
| `NEXT_PUBLIC_APP_URL`                                                                                                                                                                                 | `https://<domain>` (https, no trailing slash, not localhost)                                                                                                                                                      | yes                      |
| `NEXT_PUBLIC_APP_NAME`                                                                                                                                                                                | `DriverSetu`                                                                                                                                                                                                      | yes                      |
| `DATABASE_URL`                                                                                                                                                                                        | Supabase transaction pooler string (port 6543)                                                                                                                                                                    | yes                      |
| `DATABASE_SSL`                                                                                                                                                                                        | `no-verify` (or `verify` plus `DATABASE_SSL_CA`)                                                                                                                                                                  | yes (remote DB)          |
| `SESSION_SECRET`                                                                                                                                                                                      | 32+ random characters (`openssl rand -base64 48`)                                                                                                                                                                 | yes                      |
| `CRON_SECRET`                                                                                                                                                                                         | 16+ random characters (step 1.7) **new**                                                                                                                                                                          | yes                      |
| `PAYMENT_PROVIDER`                                                                                                                                                                                    | `razorpay` (or leave unset: auto when both keys are set)                                                                                                                                                          | yes                      |
| `RAZORPAY_MODE`                                                                                                                                                                                       | `live`                                                                                                                                                                                                            | yes                      |
| `RAZORPAY_KEY_ID`                                                                                                                                                                                     | `rzp_live_...`                                                                                                                                                                                                    | yes                      |
| `RAZORPAY_KEY_SECRET`                                                                                                                                                                                 | from step 1.2                                                                                                                                                                                                     | yes                      |
| `RAZORPAY_WEBHOOK_SECRET`                                                                                                                                                                             | from step 1.2                                                                                                                                                                                                     | yes                      |
| `OTP_PROVIDER`                                                                                                                                                                                        | `msg91`                                                                                                                                                                                                           | yes                      |
| `MSG91_AUTH_KEY`                                                                                                                                                                                      | step 1.3                                                                                                                                                                                                          | yes                      |
| `MSG91_OTP_TEMPLATE_ID`                                                                                                                                                                               | step 1.3                                                                                                                                                                                                          | yes                      |
| `MSG91_OTP_VARIABLE`                                                                                                                                                                                  | `OTP` (only if your template variable differs)                                                                                                                                                                    | no                       |
| `EMAIL_PROVIDER`                                                                                                                                                                                      | `brevo` or `resend`                                                                                                                                                                                               | yes                      |
| `BREVO_API_KEY` or `RESEND_API_KEY`                                                                                                                                                                   | step 1.4                                                                                                                                                                                                          | yes                      |
| `EMAIL_FROM_ADDRESS` / `EMAIL_FROM_NAME`                                                                                                                                                              | `no-reply@<domain>` / `DriverSetu`                                                                                                                                                                                | yes                      |
| `STORAGE_PROVIDER`                                                                                                                                                                                    | `supabase-private` **new**                                                                                                                                                                                        | yes                      |
| `SUPABASE_URL`                                                                                                                                                                                        | `https://xxxx.supabase.co` **new**                                                                                                                                                                                | yes                      |
| `SUPABASE_SERVICE_ROLE_KEY`                                                                                                                                                                           | service_role key **new**                                                                                                                                                                                          | yes                      |
| `SUPABASE_STORAGE_BUCKET`                                                                                                                                                                             | `kyc-documents` **new** (default)                                                                                                                                                                                 | no                       |
| `RATE_LIMIT_PROVIDER`                                                                                                                                                                                 | `redis`                                                                                                                                                                                                           | yes                      |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`                                                                                                                                                 | step 1.5                                                                                                                                                                                                          | yes                      |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT`                                                                                                                                            | step 1.6                                                                                                                                                                                                          | yes                      |
| `ETA_AVG_SPEED_KMPH`                                                                                                                                                                                  | `25` **new** (average city speed used for the approximate driver ETA; allowed 5 to 80)                                                                                                                            | no                       |
| `NEXT_PUBLIC_MAP_TILE_URL`                                                                                                                                                                            | **new**, default `https://tile.openstreetmap.org/{z}/{x}/{y}.png`. OpenStreetMap's public tile servers are for light use; for real traffic use a hosted tile provider's URL template. Must contain `{z}/{x}/{y}`. | no                       |
| `NEXT_PUBLIC_LEGAL_BUSINESS_NAME`, `NEXT_PUBLIC_LEGAL_ADDRESS`, `NEXT_PUBLIC_SUPPORT_EMAIL`, `NEXT_PUBLIC_SUPPORT_PHONE`, `NEXT_PUBLIC_GRIEVANCE_OFFICER_NAME`, `NEXT_PUBLIC_GRIEVANCE_OFFICER_EMAIL` | legal and support details shown on legal pages                                                                                                                                                                    | yes (warning if missing) |

`NEXT_PUBLIC_*` values are baked in at build time and visible to every visitor: never put a secret there.

## 3. Database migrations (order matters)

Run from your computer with the **session pooler** (port 5432) string, never `migrate dev` or `migrate reset` on production:

```bash
git pull
npm ci
npx prisma generate
DATABASE_URL="<session pooler string>" npx prisma migrate status
DATABASE_URL="<session pooler string>" npx prisma migrate deploy
DATABASE_URL="<session pooler string>" npx prisma migrate status   # expect: Database schema is up to date!
```

`migrate deploy` applies every folder in `prisma/migrations` in timestamp order. The newest migration is **`20261212100000_launch_features_tracking_chat_policy_storage`** (live tracking, booking chat, cancellation and no-show policy columns, private storage columns, cash-dues recovery). Deploy the migration **before** the new application code, otherwise the new code queries columns that do not exist yet.

Do not run the demo seed on production. Create pricing and commission rows from Admin > Pricing, then the first super-admin (`scripts/bootstrap-super-admin.ts`, see the guide, section C6).

## 4. Cron jobs

`vercel.json` already contains:

```json
{
  "crons": [
    { "path": "/api/cron/document-expiry", "schedule": "30 20 * * *" },
    { "path": "/api/cron/booking-expiry", "schedule": "0 21 * * *" }
  ]
}
```

- `document-expiry`: daily at 20:30 UTC (02:00 IST), expires driver documents.
- `booking-expiry`: currently ONCE A DAY (`0 21 * * *`, 02:30 IST) so the project deploys on Vercel Hobby. **Before a real launch on Vercel Pro, change the schedule back to `*/15 * * * *`.** It auto-expires unanswered paid requests (2 hours without a driver answer, or 1 hour before the start time, whichever is earlier) with a full refund, and expires unpaid prepaid requests.
- Vercel sends `Authorization: Bearer <CRON_SECRET>` automatically when `CRON_SECRET` is set in the project.
- **Vercel Hobby only allows cron jobs that run once per day**; a `*/15` schedule makes the deployment fail validation on Hobby. Options: (a) Vercel Pro, or (b) remove the `booking-expiry` entry from `vercel.json` and call it from an external scheduler such as cron-job.org every 15 minutes:
  - URL: `https://<domain>/api/cron/booking-expiry`, method GET (POST also works)
  - Header: `Authorization: Bearer <CRON_SECRET>`
  - Without the scheduler, expiry still happens lazily when lists load, but unanswered requests stay open until someone opens a booking screen.
- Test by hand (expect `{"ok":true,...}`; a wrong secret gives 401, a missing secret 503):

```bash
curl -i -H "Authorization: Bearer $CRON_SECRET" https://<domain>/api/cron/booking-expiry
curl -i -H "Authorization: Bearer $CRON_SECRET" https://<domain>/api/cron/document-expiry
```

## 5. Run the readiness checks (local, with the production variables loaded)

Pull the production variables into a local file that is **not committed**, then run every check:

```bash
vercel env pull .env.production.local --environment=production
set -a; source .env.production.local; set +a      # or export them another way
npm run check:production -- --network
```

`check:production` prints PASS, WARN or FAIL for each item (never secret values) and exits non-zero on any FAIL: production mode, https app URL, secret lengths, database connection and pending migrations, Razorpay live keys and webhook secret, MSG91, email, Supabase storage settings (and with `--network` whether the bucket is private), Redis, VAPID, legal details. **Fix every FAIL. Read every WARN.** After deploy the same information (without database checks) is on `/admin/system-status` for any admin.

Provider checks (each uses the live credentials):

```bash
npm run check:storage                                   # uploads, reads back and deletes a tiny test file in the private bucket
npm run check:delivery -- --sms +91XXXXXXXXXX           # one real SMS (costs one credit); prints provider status
npm run check:delivery -- --email you@example.com       # one real email; check the inbox AND spam
npm run check:razorpay                                  # TEST mode only; refuses live keys
```

`check:delivery` prints `[provider=... status=...]` on failure: `401/403` = wrong key; `200` with a message = MSG91 rejected the request (template id, DLT approval, sender, balance); `422/400` = bad sender address or unverified domain.

## 6. Deploy and register the webhook

1. Push to the production branch and wait for the Vercel build to finish. Open `https://<domain>/api/health`: expect `{"status":"ok","environment":"production",...}`.
2. Now add the Razorpay webhook (step 1.2, item 3) using the same `RAZORPAY_WEBHOOK_SECRET` you set in Vercel. In the webhook screen use **Send test webhook** if offered: the app answers 200 for an unknown order (logged as `razorpay_webhook_unknown_order`) and 401 if the secret is wrong.
3. Sign in as the super-admin, open **`/admin/system-status`**: Payments, SMS, Email, File storage, Rate limiter, Web push and Cron secret should all say **Live**, and no check should say Fail.

## 7. Go-live smoke test with real money (about Rs. 1)

Run it yourself, once, before announcing the launch.

```bash
npm run smoke:live-payment -- create            # prints a Rs.1 Razorpay payment link
# open the link, pay Rs.1 with a real UPI/card
npm run smoke:live-payment -- status plink_XXXX # shows payment id pay_XXXX once paid
npm run smoke:live-payment -- refund pay_XXXX   # refunds the Rs.1 through the same code the app uses
```

Then confirm in the Razorpay Dashboard:

- Transactions shows the Rs.1 payment captured and then the refund (processed or pending; a refund normally reaches the payer in 5 to 7 working days).
- **Webhooks > your webhook > Logs** shows `payment.captured`, `refund.created` and (later) `refund.processed` with response **200**. Any 401 means the webhook secret differs between Razorpay and Vercel.

Full product test: create a customer and a driver (real mobile numbers, real OTP SMS), approve the driver's KYC as admin (the uploaded document must open from the admin KYC screen), book with online payment of the cheapest fare, accept as driver, then cancel as the customer more than 2 hours before the start and confirm the full refund arrives; repeat inside 2 hours and confirm the 20 percent fee is retained and the rest is refunded.

## 8. Monitoring after launch

- Vercel > **Logs**: search for these structured log lines and set alerts on them: `razorpay_webhook_amount_mismatch`, `razorpay_webhook_refund_unmatched`, `razorpay_webhook_refund_failed`, `razorpay_webhook_capture_after_expiry`, `OTP SMS delivery failed`, `Email delivery failed`. Logs never contain OTPs, full phone numbers, full email addresses or secrets.
- Razorpay Dashboard > Webhooks > Logs: failures here mean Razorpay will retry for up to 24 hours.
- Admin > Settlements > Reconciliation daily for the first week.

## 9. Rollback plan

1. **Bad deploy (code):** Vercel > Deployments > pick the last good deployment > **Promote to Production** (instant, no rebuild).
2. **Migration problem:** migrations are forward-only. Do not edit or delete applied migrations and never run `migrate reset` on production. If the newest migration is the cause: promote the previous deployment (old code ignores the new, additive columns), then fix forward with a new migration. Before every production migration take a Supabase backup (Dashboard > Database > Backups, or `pg_dump`); restoring a backup is the last resort and loses data written after it.
3. **Payments misbehaving:** set `PAYMENT_PROVIDER=test` is NOT a safe rollback in production (customers would "pay" nothing). Instead, in Razorpay Dashboard disable the webhook or the live key, and in Vercel promote the previous deployment. Refund affected payments from the Razorpay dashboard (or the admin refund API `POST /api/payments/<paymentId>/refund`) (the app logs `razorpay_webhook_refund_unmatched` for refunds it did not create).
4. **SMS or email provider down:** logins by OTP fail quietly (the user can retry); switching provider means changing `OTP_PROVIDER` / `EMAIL_PROVIDER` and redeploying.
5. **Leaked secret:** rotate it at the provider first (Razorpay key, MSG91 authkey, Supabase service_role key, Upstash token), update Vercel, redeploy. Rotating `SESSION_SECRET` signs everyone out.
6. Keep the previous `.env` values (in your password manager) until the new deployment has been stable for 24 hours.

## 10. Known limits (be honest with yourself before launch)

- Everything in this repository was tested with mocked HTTP and unit or database tests. Real Razorpay, MSG91, Brevo/Resend, Supabase Storage and Upstash behaviour is only proven by steps 5 to 7 above.
- Razorpay may reject a partial refund if the payment is not fully settled yet or the account balance is low: the app keeps the refund pending and retries it (customer bookings screen / next job run); you can also refund from the Razorpay dashboard.
- SMS needs approved DLT templates; without them MSG91 answers HTTP 200 with an error type and the app counts that as a failure (nothing is delivered).
