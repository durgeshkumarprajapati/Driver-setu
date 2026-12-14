# DriverSetu — Audit Log Architecture

## 1. Existing & Unified Audit Mechanisms
DriverSetu preserves domain-specific append-only audit tables without duplicating them:
- `AuthAuditLog`: Authentication, OTP, password reset, session revocation, OAuth events.
- `BookingAuditEvent`: Booking status transitions and reasons.
- `TripEvent`: Trip lifecycle and Start/End OTP verification events.
- `PaymentAuditEvent`: Payment creation, capture, webhook, and refund events.
- `AdminAuditLog`: Administrative KYC review, pricing configuration, dispute resolution, review moderation, and offer management.

## 2. Admin Audit Log Viewer (`/[locale]/admin/audit`)
- Protected by `audit:read_all` (`ADMIN` role only).
- `listUnifiedAuditLogsRepo` aggregates recent `AdminAuditLog` and `AuthAuditLog` records in descending chronological order (`GET /api/admin/audit-logs`), excluding raw session tokens, OTPs, passwords, IP addresses, and user agents.
- Audit records are append-only; no update or delete endpoints exist.
