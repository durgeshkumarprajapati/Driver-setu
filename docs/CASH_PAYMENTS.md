# Payments: Razorpay checkout and cash (2026-12-02)

## Which provider is used
- `PAYMENT_PROVIDER` is optional. When unset, **Razorpay is used if both `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` are set**, otherwise the built-in test provider (no real gateway; payments created with it show `Provider: TEST` and `order_test_...`).
- Safety guard (startup error if violated): key prefix must match `RAZORPAY_MODE` (`rzp_test_` for `test`, `rzp_live_` for `live`); `live` additionally requires `APP_ENVIRONMENT=production`. Live charging is therefore impossible by accident.
- Unit/integration test runs pin `PAYMENT_PROVIDER=test` (vitest config) so real keys in `.env` are never used by tests.
- Check your credentials against the real Razorpay test API: `npm run check:razorpay` (creates a Rs.1 *order*, which is not a charge).

## Customer flow (after the trip is completed)
Payment page (`/customer/payments/[id]`) offers two options:
1. **Pay online**: `POST /api/payments/[id]/checkout` makes sure a Razorpay order exists for the configured provider (creates/replaces it if missing or minted by another provider, e.g. an old test-provider order) and returns the public key id + order id. The amount always comes from the stored server-side payment. The browser opens Razorpay Checkout (`checkout.razorpay.com`, allowed by the CSP); on success it calls `POST /api/payments/[id]/verify` with Razorpay's signature. The server verifies `HMAC-SHA256(order_id|payment_id, key_secret)` and only then marks the payment CAPTURED and credits the driver ledger. A failed or abandoned attempt leaves the payment PENDING and can be retried on the same order.
2. **Pay cash**: `POST /api/payments/[id]/cash` marks the payment as cash (still unpaid) and notifies the driver. The customer can still switch to online until the driver confirms.

## Driver flow (cash)
On the completed trip page the driver sees "Collect Rs.X in cash" and **Confirm cash received** (`POST /api/driver/trips/[tripId]/cash-received`). Only the trip's own driver can confirm; only for a payment the customer chose as cash; idempotent. The payment becomes CAPTURED, audit events `CASH_CONFIRMED` + `PAYMENT_CAPTURED` record who confirmed, and the customer is notified.

## What cash deliberately does NOT do
- **No driver ledger entry** (the ledger means "platform owes the driver"; crediting it would pay the driver twice). See **OBD-10** in OPEN_BUSINESS_DECISIONS.md for the open question of commission recovery.
- **No gateway refund**: cash refunds happen directly between driver and customer; the admin refund API refuses cash payments.
- Cash is trust-based (driver attests receipt). Customer disputes use the existing disputes feature.

## Razorpay setup checklist (test mode)
1. `.env`: `RAZORPAY_KEY_ID=rzp_test_...`, `RAZORPAY_KEY_SECRET=...`, `RAZORPAY_MODE=test` (leave `PAYMENT_PROVIDER` unset or `razorpay`).
2. Restart the server; run `npm run check:razorpay` (expect "OK").
3. Optional, for payments that complete while the browser is closed: set `RAZORPAY_WEBHOOK_SECRET` and add a Razorpay webhook to `https://<public-host>/api/webhooks/razorpay` (events `payment.captured`, `payment.failed`, `refund.processed`). Webhooks cannot reach `localhost`; checkout still works without them because the customer's browser returns the signed result.
4. Test with Razorpay's test cards / UPI (`success@razorpay`); no real money moves in test mode.

## Verification status
Automated: 13 unit tests (provider selection, live/test guard, Razorpay REST client against a mocked network, real signature scheme), a cash integration test (needs PostgreSQL), API auth e2e. **Not automated:** a real Razorpay Checkout payment in a browser and real webhooks (need your credentials, network and a human completing the modal).
