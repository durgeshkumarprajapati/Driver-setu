# DriverSetu — PWA Security & Caching Policy

## 1. Installability & Manifest
- Web App Manifest served at `/manifest.webmanifest` (`src/app/manifest.ts`) with `DriverSetu`, `#102746` theme color, `#F7F5F0` background color, and `/icons/icon.svg`.
- Service worker (`public/sw.js`) registered progressively via `PwaManager` (`src/components/pwa/pwa-manager.tsx`) and served with `Cache-Control: no-cache, no-store, must-revalidate` (`next.config.ts`).

## 2. Strict Exclusion Rules (Never Cached)
`public/sw.js` **never** caches:
- `/api/*` endpoints (including OTP requests/verification, auth, payments, KYC, bookings, notifications).
- Authenticated portal routes (`/customer/*`, `/driver/*`, `/admin/*`), `/login`, `/reset-password`.
- Any non-`GET` request or request carrying an `Authorization` header.
- Any response with `Cache-Control: no-store`.

## 3. Offline Fallback & Logout Cleanup
- Offline navigation falls back safely to `/en/offline` or `/ur/offline` (`src/app/[locale]/offline/page.tsx`), which contains zero OTPs or user data.
- `PortalLogoutButtons` invokes `clearPwaCachesOnLogout()` on sign-out and sign-out-all, posting `CLEAR_USER_CACHES` to the active service worker and clearing browser CacheStorage.

## Update 2026-11-30: stale-asset bug fixed
`public/sw.js` served `/_next/static/*` **cache-first** (despite a "network-first" comment). In development, chunk URLs are not content-hashed, so a previously registered service worker kept serving old JS/CSS: outdated layout, and React hydration mismatches (client ran cached old code while the server rendered the new). Fixes: static assets are now network-first (cache only as offline fallback); cache renamed `driversetu-shell-v2` so `activate` purges the old one; `PwaManager` registers the worker only in production and, in development, unregisters any existing worker and clears caches. Private-route exclusions and `CLEAR_USER_CACHES` are unchanged (unit test enforces them). Browsers that still hold the old worker recover after the new `sw.js` activates (reload twice) or via DevTools > Application > Clear site data.

## Update 2026-11-30 (Web Push)
The service worker is registered in every environment again (required for push); the stale-asset risk is addressed by network-first static handling and the `v2` cache. It now also handles `push`, `notificationclick` and `pushsubscriptionchange` (see WEB_PUSH.md). The earlier statement that development never registers a worker no longer applies.
