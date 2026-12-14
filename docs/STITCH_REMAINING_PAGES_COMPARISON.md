# Stitch comparison: remaining pages (static review, 2026-12-02)

Method: Stitch `code.html` files (from `stitch_driversetu_mobility_marketplace_design.zip`) compared with our
code. No browser run, so visual fidelity (spacing, radii, rendered colours) is NOT VERIFIED; the findings below are
structural (sections, fields, states, i18n, RTL). Approved deviations are not counted as gaps: fixed trip PIN
instead of start/end OTP, no offline OTP caching, no invented 24x7 helpline or phone number, demo data labelled.

Status: FIXED = changed in code, OPEN = buildable, not done yet, NEEDS FEATURE = needs backend/provider/decision.

## Fixed in this pass
| Area | Fix |
|---|---|
| Customer vehicles | Unauthenticated redirect pointed to non-existent `/customer/login`; now `/login`. Delete now asks for confirmation. |
| Booking form | Default start time was UTC (`toISOString`), showing the wrong hour; now local time. |
| Driver profile | Average rating used only the latest 5 reviews; now the aggregate over all published reviews, with the true count. Removed customer-facing "Demo Commission" row and internal "OBD-02/03" text. Hard-coded English moved to i18n. |
| Landing | Search "Your Vehicle" select offered Sedan/SUV/Hatchback but filtered by transmission; now labelled Transmission (Automatic / Manual / Any). "Rating (Demo)" translated. |
| Discovery | Hard-coded Sort / Filters / Reset all / Verified / Book Now moved to i18n. |
| Onboarding | "Step n of 4" and step aria-labels translated. |
| RTL | Direction arrows now flip (`rtl:rotate-180`) on landing, driver profile, onboarding Back/Next. Phone inputs, OTP boxes and payment reference forced `dir="ltr"`. |
| Payments | Failure is now a framed card (title, error, retry or cash hint). |
| Help & Support | New `/customer/help` and `/driver/help` (FAQ, in-app contact guidance, optional `NEXT_PUBLIC_SUPPORT_EMAIL`). |

## OPEN (buildable now)
- Booking: no fare-breakdown aside, no confirmation step, no stepper; notes should be a textarea; package should set duration.
- Trip tracking: single column instead of 7/5; PIN card not the dark/gold Stitch style; no driver card.
- Search cards: no price/estimate line; sort lacks "Lowest price"; sidebar duplicates the criteria bar.
- Admin KYC: no queue + inspector layout; approve button small. (Server already requires a rejection reason of 3+ chars.)
- Admin offers: discount shown as raw enum text; "Used:" hard-coded English; no redemption cap field in form.
- Admin pricing: no driver/platform split tiles.
- Admin disputes: no priority/age chips; tabs lack `role="tablist"`.
- Admin audit: list instead of table; no filters.
- Preferences page heading says "Customer portal" instead of "Notification preferences"; toggles are checkboxes.
- Vehicles/locations: column order and card styling differ from Stitch (form should follow the list on mobile).
- Auth: login tabs lack ARIA tab roles; no +91 prefix adornment; OTP view is a single input rather than four boxes with resend timer.
- PWA: no install prompt, no update-available banner, no in-app offline banner.
- Urdu: no Urdu-capable web font loaded (`latin` subsets only); relies on system fonts.
- Landing header: missing About/Contact anchors; Date & Time block is static text, not an input.
- Account sub-navigation chips and a mobile bottom nav for customers.

## NEEDS FEATURE (not built; no placeholder UI added)
Map and list/map toggle, ETA, call/message driver, vehicle selection in booking, pay-at-booking and saved cards,
on-time % and trip counts, per-vehicle driver notes, per-event notification preferences and quiet hours,
support tickets and request form, RBAC permission matrix, audit actor/IP and export, KYC document preview and
resubmission status, offer KPIs / scheduled status / city scope, multi-field pricing and surge toggles,
dispute refund/settlement impact and telemetry, calculator trip type / segment / night allowance, rewards.
Live fleet monitor is correctly not linked.
