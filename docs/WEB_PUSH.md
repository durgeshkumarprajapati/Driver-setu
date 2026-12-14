# Web Push (VAPID) Notifications

Browser push for DriverSetu users (drivers and customers). Implemented 2026-11-30.

## Setup
1. Generate a key pair **once** and keep it stable (rotating it invalidates every saved subscription):
   ```bash
   npx web-push generate-vapid-keys
   ```
2. Set environment variables (server only; never commit):
   - `VAPID_PUBLIC_KEY`  - safe to expose; the app serves it to browsers via `GET /api/push/config`
   - `VAPID_PRIVATE_KEY` - **secret**
   - `VAPID_SUBJECT`     - `mailto:you@domain` or an `https://` contact URL
3. Apply the migration: `npx prisma migrate deploy` (adds table `PushSubscription`).
4. Serve over **HTTPS** (browsers only allow push on secure origins; `http://localhost` is allowed for development).
5. Restart the server so the variables are read.

If any variable is missing/invalid, push is reported as not configured: the toggle says so, subscribe returns 503, and deliveries are recorded as `UNSUPPORTED`. Nothing is faked.

## How it works
- `PushNotificationToggle` (driver dashboard, driver + customer notification pages) asks permission, subscribes via the service worker with the public key, and saves the subscription (`POST /api/push/subscriptions`). It re-syncs on load, and drops subscriptions made with an old key.
- When `dispatchNotification` runs for a **BOOKING or TRIP** event, `PUSH` is added automatically **only if the recipient has a subscribed browser** (and the user's `bookingUpdatesEnabled` preference is not off). IN_APP delivery is unchanged.
- The server renders the title/body in the recipient's `preferredLocale` (English fallback), encrypts it, signs it with the VAPID private key and sends it with `web-push` (TTL 1 h, urgency high, 5 s timeout, awaited so it works on serverless).
- `public/sw.js` shows the notification on `push` (always, as browsers require), opens the same-origin `url` on `notificationclick` (focusing an existing tab if open), and re-subscribes on `pushsubscriptionchange`.
- New booking request -> the driver is pushed "New Booking Request" (see `createBookingRepo`).

## Delivery status semantics (honest reporting)
| Status | Meaning |
|---|---|
| `DELIVERED` | At least one browser vendor push service (FCM / Mozilla / Apple) **accepted** the message (HTTP 2xx). It does not prove the user saw it (device may be off; OS may suppress). `providerMessageId` shows e.g. `1/2 endpoints accepted`. |
| `FAILED` | Every endpoint was rejected or errored. `lastError` has only the HTTP status, never the endpoint. |
| `UNSUPPORTED` | VAPID not configured, or no subscription (nothing attempted). |
- 404/410 from the push service deletes that subscription. 5 consecutive other failures also delete it. Max 10 subscriptions per user (oldest pruned). The same browser signing in as another user moves the subscription to that user.

## Security
- Push payloads contain only a localized title/body, a same-origin path and an event tag: **no OTPs, tokens, phone numbers or addresses**. Notification text for OTP/security events must never be sent through push.
- Endpoints require a session (`notification:read_own`), same-origin (CSRF) checks, rate limits (30/min subscribe, 5/min test), `Cache-Control: no-store`. Only `https://` endpoints with bounded base64url keys are accepted; users can remove only their own subscriptions.
- The private key is never returned by any API or logged; error strings exclude endpoints and key material.

## Verify end to end (manual - needs a real browser)
1. Set the three variables, run `npx prisma migrate deploy`, start the app, sign in as a driver.
2. Driver dashboard -> **Enable notifications** -> allow in the browser prompt. Status becomes "on".
3. Click **Send test notification**. A system notification must appear within seconds (close the tab to prove background delivery). Clicking it opens the app.
4. Sign in as a customer in another browser/profile, book that driver. The driver's browser shows "New Booking Request".
5. Check the database: `NotificationDelivery` row with `channel = PUSH`, `status = DELIVERED`.
Platform notes: iPhone/iPad require the app to be added to the Home Screen first (iOS 16.4+). Chrome/Edge/Firefox/Opera/Samsung Internet on desktop and Android work in a normal tab.

## Automated tests
- `tests/unit/web-push.test.ts`: validation, payload safety, localization, VAPID status, real encryption + VAPID signing with generated keys, result mapping, delivery status mapping, service worker handlers.
- `tests/integration/push-notifications.test.ts` (PostgreSQL; mocks only the outbound HTTP call): rows, localization, multi-device, 410 cleanup, failure pruning, ownership, caps, test push.
- `tests/e2e/web-push.spec.ts`: auth, validation, CSRF, no-store, toggle, service worker.
Not automated: real delivery through FCM/Mozilla/Apple to a physical browser (requires keys, network and a human-granted permission).
