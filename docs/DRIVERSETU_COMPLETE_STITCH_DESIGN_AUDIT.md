# DriverSetu — Complete Stitch Design Audit (31 Screens & 36 App Routes)

## 1. Design Reference Inventory Status
| Artifact | Status | Details |
| :--- | :--- | :--- |
| `DRIVERSETU.pdf` | Present | 31 pages, vector/text export matching all 31 Stitch screens |
| `stitch_driversetu_mobility_marketplace_design.zip` | Present | 31 `code.html` screens under `stitch_driversetu_mobility_marketplace_design/` |
| `driversetu_design_system.md` | **Missing** | Standalone file not present in workspace root; design tokens are documented in `docs/DESIGN_SCREEN_INVENTORY.md` and `src/app/[locale]/globals.css` (`#102746` Navy, `#D9B978` Gold, `#F7F5F0` Warm Ivory, `#263445` Slate) |
| `docs/DESIGN_SCREEN_INVENTORY.md` | Present | Baseline 31-screen catalog |

## 2. Core Design Tokens (Verified Against Stitch HTML & `DRIVERSETU.pdf`)
- **Primary Navy:** `#102746` (`bg-primary`, hero, dark verification band, primary buttons, footer)
- **Accent Gold:** `#D9B978` (`bg-secondary`, primary hero CTA, verification badges, active highlights)
- **Surface Warm Ivory:** `#F7F5F0` / `#FAF8F4` (`bg-surface`, light card sections, inputs)
- **Text Ink / Slate:** `#16202E` / `#263445` (`text-on-surface`)
- **Typography:** `Plus Jakarta Sans` (display/headings), `Inter` (body), tabular numerals for INR fares/stats, Material Symbols / Lucide icons.
- **RTL Support:** `dir="rtl"` for `ur` (Urdu) locale with mirrored padding/margins and typography.

## 3. Complete 31 Stitch Screens ↔ 36 App Routes Mapping
| # | Stitch Screen (`code.html`) | App Route(s) | Status | Audit Notes |
| :---: | :--- | :--- | :--- | :--- |
| 1 | `driversetu_public_landing_page` | `/[locale]` | Aligned | Matches navy hero, gold CTA, 4-step verification, testimonials, PWA card, footer |
| 2 | `driversetu_trip_fare_commission_calculator` | `/[locale]/calculator` | Aligned | Public calculator using `SystemSetting` rules + INR formatting |
| 3 | `customer_portal_authentication_login` | `/[locale]/login`, `/[locale]/forgot-password`, `/[locale]/reset-password`, `/[locale]/driver/login`, `/[locale]/admin/login` | Aligned | Unified navy-branded auth cards, Google OAuth + credentials |
| 4 | `customer_portal_onboarding_wizard` | `/[locale]/customer/onboarding` | Aligned | 3-step customer onboarding wizard |
| 5 | `customer_portal_dashboard` | `/[locale]/customer` | Minor Polish | Ensure consistent portal shell spacing, navy/ivory card contrast & mobile nav wrap |
| 6 | `customer_portal_find_a_driver_search_map` | `/[locale]/drivers` | Aligned | Search filters, driver cards, availability badges |
| 7 | `customer_portal_driver_profile` | `/[locale]/drivers/[driverId]` | Aligned | Verified badges, vehicle classes, languages, reviews |
| 8 | `customer_portal_booking_wizard_checkout` | `/[locale]/customer/book` | Aligned | Step-by-step booking checkout + coupon/fare summary |
| 9 | `customer_portal_live_trip_tracking_otp` | `/[locale]/customer/trips/[tripId]`, `/[locale]/customer/trips`, `/[locale]/customer/bookings` | Aligned | 4-digit OTP handshake display & live trip status timeline |
| 10 | `customer_portal_vehicle_management` | `/[locale]/customer/vehicles` | Aligned | Vehicle cards, add/edit/delete |
| 11 | `customer_portal_saved_addresses` | `/[locale]/customer/locations` | Aligned | Saved pickup/dropoff addresses |
| 12 | `customer_portal_payment_methods` | `/[locale]/customer/payments`, `/[locale]/customer/payments/[paymentId]` | Aligned | Payment history, capture/refund status, invoice details |
| 13 | `customer_portal_notification_preferences` | `/[locale]/customer/notifications`, `/[locale]/customer/preferences` | Aligned | Notification inbox + channel/preference toggles |
| 14 | `customer_portal_help_support_center` | *Deferred (OBD-07)* | Deferred | Pending customer support business decisions |
| 15 | `customer_portal_referral_loyalty_rewards` | *Deferred* | Deferred | Pending approved reward rules |
| 16 | `driver_portal_registration_wizard_mobile` | `/[locale]/driver/login` (registration tab/flow) | Aligned | Mobile-first driver onboarding |
| 17 | `driver_portal_dashboard_booking_requests_mobile` | `/[locale]/driver` | Minor Polish | Ensure mobile bottom/header nav and request cards stay clean at `390px` |
| 18 | `driver_portal_active_trip_otp_mobile` | `/[locale]/driver/trips/[tripId]` | Aligned | 4-digit OTP entry & trip state controls |
| 19 | `driver_portal_kyc_earnings_mobile` | `/[locale]/driver/kyc`, `/[locale]/driver/earnings`, `/[locale]/driver/notifications` | Aligned | KYC upload/status + append-only Phase 12 ledger view |
| 20 | `driver_portal_performance_ratings_mobile` | `/[locale]/driver/performance` | Aligned | Ratings, acceptance/completion metrics |
| 21 | `driver_portal_payout_tax_settings_mobile` | `/[locale]/driver/payouts` | Aligned | Payout ledger summary + explicit OBD-01/02/03/09 deferral banner (no bank/PAN collection) |
| 22 | `admin_portal_operations_financial_dashboard` | `/[locale]/admin` | Minor Polish | Gate reconciliation API card by `admin:operations:reconciliation:read` & display 9 persisted buckets cleanly |
| 23 | `admin_portal_kyc_verification_workspace` | `/[locale]/admin/kyc` | Aligned | KYC document review queue |
| 24 | `admin_portal_pricing_surge_config` | `/[locale]/admin/pricing` | Aligned | `SystemSetting` demo/commercial pricing & commission rules |
| 25 | `admin_portal_offers_coupons_manager` | `/[locale]/admin/offers` | Aligned | Coupon creation & active rules |
| 26 | `admin_portal_disputes_reviews_queue` | `/[locale]/admin/disputes` | Aligned | Dispute triage & resolution |
| 27 | `admin_portal_roles_audit_logs` | `/[locale]/admin/roles`, `/[locale]/admin/audit` | Aligned | Role management + cursor-paginated audit logs |
| 28 | `admin_portal_live_fleet_trip_monitor` | *Deferred (OBD-08)* | Deferred | Pending fleet privacy & location consent rules |
| 29 | `pwa_experience_install_offline_update_states_mobile` | `/[locale]/offline` + PWA banners | Aligned | Offline fallback screen & install state |
| 30 | `urdu_rtl_experience_customer_dashboard` | `/ur/*` (all routes in `ur`) | Aligned | `dir="rtl"` layout & Urdu translations |
| 31 | `ux_edge_states_payment_failure_empty_states_mobile` | Empty/error states across portals | Aligned | Graceful empty states & error banners |

## 4. Concrete UI Remediation Targets (Stage 4)
1. **Admin Dashboard Reconciliation Card (`/[locale]/admin`):** Gate reconciliation fetch behind super-admin / `admin:operations:reconciliation:read` authorization and render all 9 persisted financial reconciliation buckets clearly with tabular numerals and demo-derived disclosure.
2. **Portal Header & Mobile Responsiveness:** Verify no horizontal overflow at `390×844` across `/en`, `/en/calculator`, `/en/drivers`, `/en/login`, `/ur`, and portal shells.
