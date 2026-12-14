# Complete Application Test Report
Audit date 2026-11-27. Commands marked (user) were run by the project owner in their own terminal because the audit sandbox cannot reach the Postgres at localhost:5434; their output was pasted back and is reproduced here.

| Check | Command | Result |
|---|---|---|
| Prisma schema | npx prisma validate | PASS |
| Migration status | npx prisma migrate status (user) | PASS: 12 migrations, schema up to date |
| Typecheck | npm run typecheck | PASS (0 errors, re-run after fixes) |
| ESLint | npm run lint | PASS (0 errors; before fixes) |
| Unit + integration | npx vitest run (user, against live DB) | PASS: 25/25 files, 76/76 tests (before the new guard test) |
| Unit only (audit sandbox) | npx vitest run tests/unit | PASS: 15 files, 53 tests (includes new i18n-key-usage guard) |
| Production build | npm run build (user) | PASS: all routes generated incl. 77 API handlers; Proxy middleware present |
| Playwright e2e | npm run test:e2e (user) | 44/45 PASS, 1 FAIL (test locator ambiguity, fixed - see below). Re-run NOT yet done |
| Dependency audit | npm audit, npm audit --omit=dev | 4 high, one chain (effect ReDoS via Prisma), no fix available |

Integration logs showed expected negative-path errors (GiST exclusion constraints on overlapping availability/bookings, unique idempotency/review constraints, serializable write conflicts that the retry wrapper recovered from). These are the tests proving the guards work, not failures.

## Defects found and fixed in this audit
1. **Missing i18n keys (all 11 locales)**: booking.bookDriverBtn, booking.emptyBookings, nav.calculator were used by the customer dashboard but defined nowhere -> runtime MISSING_MESSAGE. Added to all 11 files. Non-English strings are drafts needing native review.
2. **Test gap**: key-parity test could not catch keys absent from every locale. Added tests/unit/i18n-key-usage.test.ts (static t('key') vs en.json); mutation-checked: fails when a key is removed.
3. **e2e failure** (phase9-operations): getByRole('link',{name:'Notifications'}) matched sidebar link and header bell (strict-mode violation). Locator scoped to the Customer Portal Navigation; assertions unchanged.

## Not executed
Responsive matrix (5 viewports, landscape, 200% zoom) across all routes; 11-locale rendering sweep; screenshot-vs-Stitch comparison; authenticated route screenshots. docs/qa/application-wide-audit/ not created. Existing visual-qa spec covers 5 public routes at 2 viewports only.
