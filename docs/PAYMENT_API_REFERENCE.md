# DriverSetu — Payment API Reference (Phase 6)

| Method | Endpoint | Permission | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/payments/create` | `payment:create` | Create order for `TRIP_COMPLETED` trip (rate-limited, idempotent) |
| `GET` | `/api/payments` | `payment:read_own` | List customer's payments |
| `GET` | `/api/payments/[paymentId]` | `payment:read_own` / `ADMIN` | Get payment & refund details |
| `POST` | `/api/payments/[paymentId]/verify` | `payment:create` | Verify checkout HMAC-SHA256 signature |
| `POST` | `/api/payments/[paymentId]/refund` | `payment:refund` (`ADMIN`) | Initiate partial or full refund |
| `POST` | `/api/webhooks/razorpay` | HMAC Signature | Process Razorpay webhook with raw body & replay protection |
