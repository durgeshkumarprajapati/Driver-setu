# Complete Localization & RTL Audit
Audit date 2026-11-27.

- 11 locale files: en hi bn mr te ta gu ur kn or ml. Key-parity unit test PASSES.
- **Defect found and fixed**: 3 keys referenced by the customer dashboard (booking.bookDriverBtn, booking.emptyBookings, nav.calculator) existed in no locale. Added to all 11. Non-English text is a draft; native review required.
- **Guard added**: tests/unit/i18n-key-usage.test.ts fails when code references a statically-named key missing from en.json (mutation-verified). Dynamic keys are not covered.
- Build generated all locale routes (all 11) successfully.
- Urdu RTL: e2e confirms dir="rtl" on /ur, /ur/login, /ur/drivers, /ur/customer/*, payments, onboarding, driver earnings/payouts, notifications, offline, calculator. Visual correctness of RTL layouts (alignment, icons, tables) NOT VERIFIED - no screenshot review.
- Other 9 non-English locales rendered in a browser on authenticated routes: NOT VERIFIED. Hardcoded-English scan and long-text overflow: NOT VERIFIED.
- Static: no physical-direction Tailwind classes (ml-/mr-/pl-/pr-/left-/right-/text-left/text-right) found in src.

## UPDATE: measured translation coverage (FAIL)
Counting values identical to en.json (725 keys per locale, brand names excluded):
bn/mr/te/ta/gu/kn/or/ml: 662 of 725 still English (~9% translated); hi and ur: 211 of 725 still English (~71% translated).
The key-parity test only checks non-empty values, so it never detected this. **Status: FAIL for 9 of 10 non-English locales; PARTIAL for hi/ur.** Requires a full translation pass plus native-speaker review (approx. 6,000 strings); not done - awaiting decision.

## UPDATE: public-route sweep (real browser, run by owner)
Public role: 10 routes x 11 locales x viewports (en/ur: 5 core + mobile landscape + tablet landscape + 200% zoom; others 390 and 1440). Hard defects: 0 overflow, 0 off-screen, 0 5xx, 0 MISSING_MESSAGE; only hard defect was the unlocalized default 404 (no html dir/lang). Fixed with [locale]/not-found.tsx + [...rest] catch-all + [locale]/error.tsx (new `errors` keys in all 11 locales; drafts). Fix not yet re-verified in browser.
Warnings: 19 small-touch-target findings per route on mobile (inline text links, native selects, hero search fields under 32px).
