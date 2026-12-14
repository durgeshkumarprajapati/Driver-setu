# DriverSetu — Razorpay Integration Guide (Phase 6)

## 1. Provider Abstraction (`PaymentProvider`)
- `PAYMENT_PROVIDER=test` (default in `.env.example` / CI): uses `TestPaymentProvider` with real HMAC-SHA256 signature verification and deterministic `order_test_*` / `rfnd_test_*` IDs. Clearly labeled `isDemoData: true`.
- `PAYMENT_PROVIDER=razorpay`: uses `RazorpayProvider` making authenticated HTTPS calls (`RAZORPAY_KEY_ID` + `RAZORPAY_KEY_SECRET`, 10s timeout) to `api.razorpay.com/v1/orders` and `/v1/payments/{id}/refund`.

## 2. Environment Variables
- `PAYMENT_PROVIDER` (`test` | `razorpay`)
- `RAZORPAY_MODE` (`test` | `live`)
- `RAZORPAY_KEY_ID` (server-only)
- `RAZORPAY_KEY_SECRET` (server-only)
- `RAZORPAY_WEBHOOK_SECRET` (server-only)

Never expose `RAZORPAY_KEY_SECRET` or `RAZORPAY_WEBHOOK_SECRET` in `NEXT_PUBLIC_*` variables or API responses.

## Update 2026-12-02
Checkout UI, automatic provider selection from credentials, a live/test guard, and a cash option are now implemented. See [CASH_PAYMENTS.md](CASH_PAYMENTS.md).
