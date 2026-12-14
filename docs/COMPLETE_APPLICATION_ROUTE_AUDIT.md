# Complete Application Route Audit

Audit date: 2026-11-27. Method in this run: **static source/design inspection only** (see "Environment limits" in COMPLETE_APPLICATION_FINAL_AUDIT_REPORT.md). No route was rendered in a browser, so every Functional / Responsive / Localization status below is **NOT VERIFIED** unless stated. "Design Status" is based on inventory/source mapping, not screenshot comparison.

Pages found: 36 `page.tsx` under `src/app/[locale]/**` (x 11 locales = 396 page instances) + 77 API `route.ts` handlers. Layout files: `src/app/layout.tsx`, `src/app/[locale]/layout.tsx` only.

| Route | Role | Page | Stitch reference | Design | Func | Resp | L10n | Evidence | Issues | Correction |
|---|---|---|---|---|---|---|---|---|---|---|
| /[locale] | Public | Landing | PDF 1 / driversetu_public_landing_page | Not compared | Not Verified | Not Verified | Not Verified | prior phase report only (not re-run) | none found statically | n/a |
| /[locale]/calculator | Public | Fare calculator | PDF 31 / driversetu_trip_fare_commission_calculator | Not compared | NV | NV | NV | – | – | – |
| /[locale]/drivers | Public | Driver discovery | PDF 5 / customer_portal_find_a_driver_search_map | Deviation (route differs from inventory `/customer/drivers`) | NV | NV | NV | – | inventory route wrong | Doc pending |
| /[locale]/drivers/[driverId] | Public | Driver profile | PDF 6 / customer_portal_driver_profile | Deviation (route name) | NV | NV | NV | – | same | Doc pending |
| /[locale]/login | Public | Customer login | PDF 2 / customer_portal_authentication_login | Not compared | NV | NV | NV | – | – | – |
| /[locale]/forgot-password | Public | Forgot password | none (closest: login pattern) | No direct ref | NV | NV | NV | – | not in inventory | – |
| /[locale]/reset-password | Public | Reset password | none | No direct ref | NV | NV | NV | – | not in inventory | – |
| /[locale]/offline | Public | PWA offline | PDF 17 / pwa_experience_install_offline_update_states_mobile | Not compared | NV | NV | NV | – | – | – |
| /[locale]/customer | Customer | Dashboard | PDF 4 (+18 RTL) | NV | NV | NV | NV | – | – | – |
| /[locale]/customer/onboarding | Customer | Onboarding | PDF 3 | NV | NV | NV | NV | – | – | – |
| /[locale]/customer/book | Customer | Booking wizard | PDF 7 | NV | NV | NV | NV | – | – | – |
| /[locale]/customer/bookings | Customer | Bookings list | none direct (closest PDF 7/8) | No direct ref | NV | NV | NV | – | not in inventory | – |
| /[locale]/customer/trips | Customer | Trips list | PDF 8 pattern | No direct ref | NV | NV | NV | – | – | – |
| /[locale]/customer/trips/[tripId] | Customer | Trip detail + OTP | PDF 8 | NV | NV | NV | NV | – | – | – |
| /[locale]/customer/vehicles | Customer | Vehicles | PDF 15 | NV | NV | NV | NV | – | – | – |
| /[locale]/customer/locations | Customer | Saved locations | PDF 19 (inventory says `/customer/addresses`) | Deviation (route name) | NV | NV | NV | – | inventory wrong | Doc pending |
| /[locale]/customer/preferences | Customer | Preferences | PDF 20 (inventory maps PDF 20 to `/customer/notifications`) | NV | NV | NV | NV | – | mapping ambiguous | – |
| /[locale]/customer/notifications | Customer | Notifications | PDF 20 | NV | NV | NV | NV | – | – | – |
| /[locale]/customer/payments | Customer | Payments | PDF 21 | NV | NV | NV | NV | – | – | – |
| /[locale]/customer/payments/[paymentId] | Customer | Payment detail/refund | PDF 21 / PDF 14 states | NV | NV | NV | NV | – | – | – |
| /[locale]/driver/login | Driver | Driver login | PDF 2 pattern | No direct ref | NV | NV | NV | – | – | – |
| /[locale]/driver | Driver | Dashboard | PDF 9 | NV | NV | NV | NV | – | – | – |
| /[locale]/driver/kyc | Driver | KYC | PDF 11 / 22 | NV | NV | NV | NV | – | – | – |
| /[locale]/driver/trips/[tripId] | Driver | Active trip OTP | PDF 10 | NV | NV | NV | NV | – | – | – |
| /[locale]/driver/performance | Driver | Performance | PDF 30 | NV | NV | NV | NV | – | – | – |
| /[locale]/driver/notifications | Driver | Notifications | none direct | No direct ref | NV | NV | NV | – | – | – |
| /[locale]/driver/earnings | Driver | Earnings | PDF 11 | NV | NV | NV | NV | – | – | – |
| /[locale]/driver/payouts | Driver | Payouts | PDF 27 | NV | NV | NV | NV | – | – | – |
| /[locale]/admin/login | Admin | Admin login | none direct | No direct ref | NV | NV | NV | – | – | – |
| /[locale]/admin | Admin | Dashboard | PDF 12 | NV | NV | NV | NV | – | – | – |
| /[locale]/admin/kyc | Admin | KYC review | PDF 13 | NV | NV | NV | NV | – | – | – |
| /[locale]/admin/pricing | Admin | Pricing | PDF 25 | NV | NV | NV | NV | – | – | – |
| /[locale]/admin/offers | Admin | Offers/coupons | PDF 24 | NV | NV | NV | NV | – | – | – |
| /[locale]/admin/disputes | Admin | Disputes/reviews | PDF 28 | NV | NV | NV | NV | – | – | – |
| /[locale]/admin/audit | Admin | Audit logs | PDF 23 | NV | NV | NV | NV | – | – | – |
| /[locale]/admin/roles | Admin | Roles | PDF 23 | NV | NV | NV | NV | – | – | – |

NV = Not Verified.

## Designs with NO implemented route (Missing)
| Stitch screen | PDF | Status |
|---|---|---|
| customer_portal_help_support_center | 16 | Missing - no route. Must not show unverified 24x7 helpline (OBD-07) when built |
| customer_portal_referral_loyalty_rewards | 29 | Missing - not approved; do not invent rules |
| driver_portal_registration_wizard_mobile | 22 | Missing as `/driver/register`; `/driver/kyc` may partly cover - Not Verified |
| admin_portal_live_fleet_trip_monitor | 26 | Missing - blocked by OBD-08 |
| ux_edge_states_payment_failure_empty_states_mobile | 14 | Shared states; no `error.tsx`/`not-found.tsx`/`loading.tsx` exist |
| driversetu_brand_platform_architecture_diagram, driversetu_pwa_mobile_showcase_graphic | – | Non-app marketing graphics; absent from existing inventory |
| urdu_rtl_experience_customer_dashboard | 18 | Reference for `/ur/customer` |

## Inventory corrections (verified against ZIP + source)
- `driversetu_design_system.md` **is present** inside the ZIP (existing inventory says absent).
- The ZIP has 31 screen folders: 29 mapped screens + 2 graphics the inventory omits.
- Inventory routes that do not exist: `/customer/drivers`, `/customer/drivers/[id]`, `/customer/addresses`, `/customer/support`, `/customer/rewards`, `/driver/register`, `/admin/fleet`.
- Real routes missing from inventory: forgot/reset-password, admin/driver login, customer/bookings, trips list, driver/kyc, driver/notifications, payments/[paymentId].
