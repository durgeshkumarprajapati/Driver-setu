# DriverSetu — Notification Architecture

## 1. Overview
The `src/modules/notifications/` module provides persistent, database-backed, idempotent notifications across all 11 supported locales (`en, hi, bn, mr, te, ta, gu, ur, kn, or, ml`) without relying on background Node.js workers or process-memory queues.

## 2. Data Model (`prisma/schema.prisma`)
- **`Notification`**: Stores `recipientUserId`, `category` (`BOOKING | TRIP | PAYMENT | KYC | DISPUTE | SECURITY | OFFER`), `eventKey`, `idempotencyKey` (`@unique`), `titleKey`, `bodyKey`, `paramsJson`, `actionUrl`, `isRead`, `readAt`, `createdAt`. Indexed by `(recipientUserId, isRead, createdAt)` and `(recipientUserId, createdAt)`.
- **`NotificationDelivery`**: Tracks per-channel delivery attempts (`IN_APP | EMAIL | SMS | WHATSAPP | PUSH`) with status (`QUEUED | ATTEMPTED | DELIVERED | FAILED | UNSUPPORTED`), `providerName`, `providerMessageId`, `attempts`, `lastError`, `attemptedAt`, and `deliveredAt`. Enforces `@@unique([notificationId, channel])`.

## 3. Domain & Security Guarantees
- **OTP & Secret Redaction**: `sanitizeNotificationParams` strips keys matching `otp|token|secret|password|cvv|pin|signature|hash` before persistence.
- **Post-Transaction Dispatch**: `dispatchNotification` is invoked only after the originating PostgreSQL transaction succeeds. Failures in notification delivery are logged without rolling back core business transactions.
- **Idempotency**: Duplicate domain events sharing an `idempotencyKey` return the existing record cleanly.
- **Customer Preferences**: `resolveTargetChannels` honors `CustomerPreference` (`emailNotifications`, `smsNotifications`, `whatsappNotifications`, `bookingUpdatesEnabled`), while preserving `SECURITY` alerts and `IN_APP` auditability.
