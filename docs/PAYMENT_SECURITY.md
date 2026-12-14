# DriverSetu — Payment Security Controls (Phase 6)

1. **Server-Calculated Amounts:** `createPaymentSchema` rejects `amountPaise` from the browser.
2. **Cryptographic Verification:** Both checkout callbacks (`/api/payments/[paymentId]/verify`) and webhooks (`/api/webhooks/razorpay`) verify HMAC-SHA256 signatures using `crypto.timingSafeEqual`.
3. **Idempotency:** `PaymentIdempotencyKey` (`(customerUserId, idempotencyKey)`) and `Refund` (`(paymentId, idempotencyKey)`) prevent duplicate financial operations.
4. **Concurrency:** All financial state changes run inside `Serializable` transactions with `withSerializableRetry` (`P2034` / `40001` retry).
5. **Ownership & RBAC:** Customers (`payment:create`, `payment:read_own`) can access only their own payments; only `ADMIN` (`payment:refund`) can initiate refunds.
6. **PCI / Data Hygiene:** Zero card PANs, CVVs, or provider secrets are stored or logged; all payment APIs return `Cache-Control: no-store`.
