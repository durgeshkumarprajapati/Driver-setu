# DriverSetu — Design & Screen Inventory (Stitch PDF Audit)

Source of truth: `DRIVERSETU.pdf` (31 pages) and `stitch_driversetu_mobility_marketplace_design.zip` (31 HTML screens). Note: standalone `driversetu_design_system.md` is not present in the workspace root; design tokens are consolidated below and audited in [DRIVERSETU_COMPLETE_STITCH_DESIGN_AUDIT.md](file:///home/ppsd-021/driver-setu/docs/DRIVERSETU_COMPLETE_STITCH_DESIGN_AUDIT.md).

## 1. Design System Tokens (`driversetu_design_system.md`)
- **Primary (Midnight Navy):** `#102746`
- **Accent (Champagne Gold):** `#D9B978`
- **Canvas (Ivory):** `#F7F5F0`
- **Text Primary (Slate Charcoal):** `#263445`
- **Muted / Outline:** `#8993A1` (`outline-variant`: `#E0E2EB`)
- **Surface White:** `#FFFFFF`
- **Success:** `#21865B` | **Error:** `#D9534F` / `#AC3231`
- **Typography:** `Manrope` (headings), `Inter` (body/UI), `Red Hat Mono` (OTPs, vehicle plates, booking IDs with `tabular-nums`), plus system/Noto fallbacks for all 10 Indian scripts.

## 2. Screen Inventory Mapped to PDF & Stitch Archive

### A. Public & Shared Experience
| PDF Page | Stitch Directory | Target Route | Notes / Corrections |
| :---: | :--- | :--- | :--- |
| 1 | `driversetu_public_landing_page` | `/[locale]` | City counts (`24 Cities`), driver counts (`18,500+`), ratings are **demo data only** until live. |
| 14 | `ux_edge_states_payment_failure_empty_states_mobile` | Shared UI states | Payment failure, no drivers found, network error, empty states. |
| 17 | `pwa_experience_install_offline_update_states_mobile` | PWA shell | **Safety Override:** Remove offline trip OTP caching from design; offline mode is limited to static shell & read-only non-sensitive info. |
| 18 | `urdu_rtl_experience_customer_dashboard` | `/ur/customer` | Canonical RTL reference for `dir="rtl"` and Urdu typography. |
| 31 | `driversetu_trip_fare_commission_calculator` | `/[locale]/calculator` (or modal) | Sample commission/rates must read from configurable pricing rules, not hardcoded constants. |

### B. Customer Portal
| PDF Page | Stitch Directory | Target Route | Notes / Corrections |
| :---: | :--- | :--- | :--- |
| 2 | `customer_portal_authentication_login` | `/[locale]/login` | Phone/OTP or email auth; server-side session/token handling. |
| 3 | `customer_portal_onboarding_wizard` | `/[locale]/customer/onboarding` | 4-step onboarding (personal, language, vehicle, address). |
| 4 | `customer_portal_dashboard` | `/[locale]/customer` | Active trip summary, quick book, saved vehicles. |
| 5 | `customer_portal_find_a_driver_search_map` | `/[locale]/customer/drivers` | Search, filters (transmission, language, rating), map/list view. |
| 6 | `customer_portal_driver_profile` | `/[locale]/customer/drivers/[id]` | Verification badges must reflect actual DB verification status. |
| 7 | `customer_portal_booking_wizard_checkout` | `/[locale]/customer/book` | Vehicle selection, schedule, fare breakdown (integer paise), Razorpay checkout. |
| 8 | `customer_portal_live_trip_tracking_otp` | `/[locale]/customer/trips/[id]` | Booking timeline, Start/End OTP display (fetched from server, never cached offline), SOS. |
| 15 | `customer_portal_vehicle_management` | `/[locale]/customer/vehicles` | Customer's own vehicles (make, model, transmission, registration plate). |
| 16 | `customer_portal_help_support_center` | `/[locale]/customer/support` | Do not advertise "24×7 Helpline" unless operations staffing is confirmed. |
| 19 | `customer_portal_saved_addresses` | `/[locale]/customer/addresses` | Home, Office, frequent pickup/drop locations. |
| 20 | `customer_portal_notification_preferences` | `/[locale]/customer/notifications` | Channel toggles (SMS, WhatsApp, Email, Push) — subject to provider integration. |
| 21 | `customer_portal_payment_methods` | `/[locale]/customer/payments` | Saved cards/UPI references via Razorpay tokens (never store raw card PAN/CVV). |
| 29 | `customer_portal_referral_loyalty_rewards` | `/[locale]/customer/rewards` | Loyalty tiers/referrals (Phase 3+ configurable feature). |

### C. Driver Portal (Mobile-First)
| PDF Page | Stitch Directory | Target Route | Notes / Corrections |
| :---: | :--- | :--- | :--- |
| 9 | `driver_portal_dashboard_booking_requests_mobile` | `/[locale]/driver` | Online/offline availability toggle, incoming booking requests. |
| 10 | `driver_portal_active_trip_otp_mobile` | `/[locale]/driver/trips/[id]` | Start OTP / End OTP entry — **server-verified only**. |
| 11 | `driver_portal_kyc_earnings_mobile` | `/[locale]/driver/earnings` | Earnings ledger (paise), KYC document status. |
| 22 | `driver_portal_registration_wizard_mobile` | `/[locale]/driver/register` | 3-step partner registration (personal, KYC docs, vehicle transmission experience). |
| 27 | `driver_portal_payout_tax_settings_mobile` | `/[locale]/driver/payouts` | Bank/UPI payout details, TDS summary (tax rules pending CA confirmation). |
| 30 | `driver_portal_performance_ratings_mobile` | `/[locale]/driver/performance` | Trip acceptance, ratings, customer reviews. |

### D. Admin Console
| PDF Page | Stitch Directory | Target Route | Notes / Corrections |
| :---: | :--- | :--- | :--- |
| 12 | `admin_portal_operations_financial_dashboard` | `/[locale]/admin` | GMV, active trips, revenue metrics (integer paise). |
| 13 | `admin_portal_kyc_verification_workspace` | `/[locale]/admin/kyc` | Document review queue with private signed URLs & audit trail. |
| 23 | `admin_portal_roles_audit_logs` | `/[locale]/admin/roles` | RBAC management and immutable audit log viewer. |
| 24 | `admin_portal_offers_coupons_manager` | `/[locale]/admin/offers` | Promo codes, validity windows, budget caps. |
| 25 | `admin_portal_pricing_surge_config` | `/[locale]/admin/pricing` | City-wise base rates, commission %, surge rules (configurable). |
| 26 | `admin_portal_live_fleet_trip_monitor` | `/[locale]/admin/fleet` | Later-phase feature; requires driver location consent & privacy controls. |
| 28 | `admin_portal_disputes_reviews_queue` | `/[locale]/admin/disputes` | Trip disputes, refund approvals, review moderation. |
