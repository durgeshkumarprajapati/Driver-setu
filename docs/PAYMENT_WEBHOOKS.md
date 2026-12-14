# DriverSetu — Payment Webhooks Specification (Phase 6)

1. **Raw Body Verification:** `POST /api/webhooks/razorpay` reads the exact raw body via `await request.text()` before JSON parsing and verifies `x-razorpay-signature` using HMAC-SHA256 (`timingSafeEqual`). Invalid signatures return `401 Unauthorized`.
2. **Replay Protection:** `PaymentWebhookEvent.eventId` (`@unique`) records every processed event ID (`x-razorpay-event-id` or payload `id`). Duplicate deliveries return `{ processed: true, duplicate: true }` with zero duplicate state transitions.
3. **Supported Events:** `payment.captured` (transitions `Payment` to `CAPTURED`) and `payment.failed` (transitions non-captured `Payment` to `FAILED`).
4. **Serverless Compatibility:** Executes synchronously within a single Vercel Function invocation backed by PostgreSQL—no persistent background worker required.
