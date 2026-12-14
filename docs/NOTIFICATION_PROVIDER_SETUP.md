# DriverSetu — Notification Provider Setup

## 1. Current Delivery Status
- **`IN_APP` (`postgresql-in-app`)**: **Implemented & Active**. Persists directly to PostgreSQL (`Notification` + `NotificationDelivery`) and marks `DELIVERED` immediately.
- **`EMAIL`, `SMS`, `WHATSAPP`, `PUSH`**: **Adapter-Ready / `UNSUPPORTED` in Demo**. External provider credentials are not configured in this environment, so `deliverToChannel` explicitly records `status: UNSUPPORTED` with a clear diagnostic message rather than faking delivery.

## 2. External Provider Prerequisites for Commercial Production
To enable external channels, provision credentials in server-only environment variables (never `NEXT_PUBLIC_*` except `VAPID_PUBLIC_KEY`):
- **Email (`EMAIL`)**: Configure `SMTP_URL` (e.g., AWS SES, Resend, or Postmark) and wire the transport inside `deliverToChannel` (`src/modules/notifications/infrastructure/channel-adapter.ts`).
- **SMS (`SMS`)**: Configure `SMS_API_KEY` and India DLT-registered sender ID / template IDs (MSG91 / Kaleyra / Gupshup).
- **WhatsApp (`WHATSAPP`)**: Configure `WHATSAPP_API_KEY` with Meta Cloud API / approved BSP templates.
- **Web Push (`PUSH`)**: **Implemented** (2026-11-30). Needs `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` and the `PushSubscription` migration. Subscriptions are stored per browser. See [WEB_PUSH.md](WEB_PUSH.md).
