# Addendum to AGENT_BRIEF_COMMON.md — launch-feature round

Read docs/AGENT_BRIEF_COMMON.md first; everything there applies EXCEPT where this addendum says otherwise.

## Schema is already extended (frozen) — new things you may rely on
Migration `20261212100000_launch_features_tracking_chat_policy_storage` + `npx prisma generate` already done. New:
- `Booking`: `endReason` (BookingEndReason), `cancellationFeePaise`, `pickupLat`, `pickupLng`; relations `noShowReport`, `cancellationFee`, `messages`.
- `BookingPrepayment`: `retainedFeePaise`, `refundAmountPaise` (refund = amountPaise - retainedFeePaise).
- `DriverEarningLedgerEntry`: `cashDuesRecoveredAt`, `cashDuesPayoutId`. `DriverPayout`: `cashDuesRecoveredPaise` (already subtracted from amountPaise), relations `cashDuesEntries`, `feeEntries`.
- `DriverKycDocument`: `storageProvider` (default 'none' = legacy metadata-only), `sha256`. (`storageKey` already exists and is unique.)
- `DriverProfile`: `noShowStrikes`, `payoutAccount`, `cancellationFees`.
- New models: `BookingNoShowReport`, `BookingCancellationFee`, `TripLiveLocation`, `BookingMessage`, `DriverPayoutAccount`; enums `BookingEndReason`, `NoShowParty`, `NoShowReportStatus`, `CancellationFeeKind`, `FeeSettlementStatus`.
- Permissions already added in src/shared/auth/index.ts: `chat:use` (customer+driver), `tracking:share_own` (driver), `tracking:view_own` (customer), `noshow:report_own` (customer+driver), `payout_account:manage_own` (driver), `policy:manage` (admin). Existing: `kyc:upload_own`, `kyc:review_all`, `settlement:manage`, `booking:cancel_own`, `booking:respond_assigned`, `trip:update_status`.
- Env (src/shared/env/index.ts, already added; do not edit): `STORAGE_PROVIDER` now accepts `supabase-private`; `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET` (default `kyc-documents`), `ETA_AVG_SPEED_KMPH` (default 25). `NEXT_PUBLIC_MAP_TILE_URL` is read by client code directly from process.env (default `https://tile.openstreetmap.org/{z}/{x}/{y}.png`).
- Admin nav key `policies` -> `/admin/policies` already in AdminShell; the page is created by the booking-policy agent. i18n key featureNav.navPolicies exists in a fragment.
- A stub `src/modules/chat/presentation/booking-chat.tsx` exports `BookingChat({ bookingId, viewerRole })` returning null; the chat agent replaces it. The tracking agent mounts it on the customer & driver trip pages; the chat agent mounts it on the customer booking detail page.

## DECISIONS made by the owner (implement exactly; make the numbers admin-configurable, defaults below)
1. **Cash commission recovery:** net the platform commission on cash trips against the driver's online earnings in the next payout. Dues that can't be netted yet carry over and are shown to the driver and admin. No weekly manual dues payment.
2. **Cancellation / no-show (after the driver accepts):** the customer cancels free until 2 hours before start. Inside 2 hours, or a confirmed customer no-show: a 20% fee goes to the driver (commission applies as usual) and the rest of the prepayment is refunded. Driver no-show, or driver cancel inside 2 hours: full refund + a strike on the driver. Cancel before acceptance = free. Fees can only be retained from a prepaid online booking; for cash bookings there is no money held, so no fee is charged (record the no-show/strike anyway). Hours, percent and the no-show wait (default 20 minutes) come from SystemSetting keys (see policy agent).
3. **Unanswered paid request:** auto-expire with a full refund after 2 hours without a driver response, or 1 hour before the start time, whichever is EARLIER. Unpaid prepaid requests keep the existing 30-minute expiry. Runs on a scheduled job (`/api/cron/booking-expiry`, CRON_SECRET bearer like /api/cron/document-expiry; add it to vercel.json every 15 minutes) AND lazily when lists load (as today).
4. **Storage/maps:** Supabase Storage private bucket for KYC files (signed URLs, admin only); OpenStreetMap tiles, no paid map keys. ETA = straight-line distance x 1.3 / ETA_AVG_SPEED_KMPH, always labelled "approximate".

## Extra rules for this round
- You may NOT edit prisma/schema.prisma, prisma/migrations, messages/*.json, src/shared/env/index.ts, src/shared/auth/index.ts.
- i18n fragments go to `i18n-fragments/<yourfeature>.json` (note: namespace "notifications.events" must be written as a NESTED object: `{"notifications": {"events": {...}}}`, NOT as a dotted key).
- Do not claim anything is verified that you could not run. The sandbox has no database, no network.
- Mobile-number ranges for tests are given per task; clean up your data.
