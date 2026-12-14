# DriverSetu — Customer Preferences (Phase 3)

## 1. Reused Locale Architecture
- `preferredLocale` is stored on `User.preferredLocale` (no duplicate column on `CustomerPreference`) and validated against all 11 supported locales (`en`, `hi`, `bn`, `mr`, `te`, `ta`, `gu`, `ur`, `kn`, `or`, `ml`), with English fallback and Urdu RTL (`dir="rtl"`).

## 2. Structured Preference Model (`CustomerPreference`)
- `preferredChannel`: `EMAIL` | `SMS` | `WHATSAPP` (future preference only)
- `emailNotifications`: boolean (future preference only)
- `smsNotifications`: boolean (future preference only)
- `whatsappNotifications`: boolean (future preference only — **WhatsApp delivery is not active**)
- `bookingUpdatesEnabled`: boolean (future preference only)
- `marketingConsent`: boolean
- `timeDisplayFormat`: `HOUR_12` | `HOUR_24`

> **No Active Delivery in Phase 3:** Changing notification preferences records user consent and channel choices only. SMS, Email, and WhatsApp delivery integrations belong to future phases.
