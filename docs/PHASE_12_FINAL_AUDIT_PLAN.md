# DriverSetu — Phase 12 Final Corrections, Financial Integrity Audit & Stitch Design Compliance Plan

## Scope & Guardrails
- **Preserve Completed Phases (0–11 & Phase 12 baseline):** No breaking workflow changes, no Phase 13 features, no resolution of open business decisions (`OBD-01`–`OBD-09`).
- **Vercel Compatibility:** Maintain serverless compatibility; Vercel Hobby/Free remains strictly for non-commercial demo/evaluation only.
- **Zero Unapproved Financial Logic:** No live payouts, no GST/TDS calculation, no bank account/IFSC/UPI/PAN collection.
- **Additive Migrations Only:** Never reset the database or drop existing rows.

## Execution Stages
1. **Stage 0 & 1 — Source Reference & 31-Screen Stitch Design Audit**
   - Inspect `DRIVERSETU.pdf` (31 pages), `stitch_driversetu_mobility_marketplace_design.zip` (31 HTML screens), and `docs/DESIGN_SCREEN_INVENTORY.md`.
   - Explicitly document that standalone `driversetu_design_system.md` is absent in the repository root and design tokens are tracked in `docs/DESIGN_SCREEN_INVENTORY.md` + Tailwind/CSS variables.
   - Produce `docs/DRIVERSETU_COMPLETE_STITCH_DESIGN_AUDIT.md` mapping all 31 Stitch screens to the 36 Next.js `src/app/[locale]/**/page.tsx` routes.

2. **Stage 2 — Reconciliation RBAC Remediation**
   - Add dedicated permission `admin:operations:reconciliation:read` in `src/shared/auth/index.ts` (not automatically implied by ordinary `admin:access`).
   - Enforce `admin:operations:reconciliation:read` and super-admin/authorized-finance check on `GET /api/admin/operations/reconciliation`, returning `401` (unauthenticated) / `403` (ordinary non-superadmin) / `200` (authorized), and record an `AdminAuditLog` entry on access.
   - Gate reconciliation fetch on `src/app/[locale]/admin/page.tsx` cleanly without noisy errors for ordinary admins.

3. **Stage 3 — Financial Ledger Immutability & Refund Adjustments**
   - Update `prisma/schema.prisma` (`DriverEarningEntryType`: `EARNING | REFUND_ADJUSTMENT`, `entryType`, `refundId @unique`, `parentEntryId`, `isDemoDerived`, `pricingSettingKey`, `Trip.earningEntries`, `Payment.earningEntries`).
   - Create additive migration `phase12_ledger_immutability_and_refund_adjustments` with partial unique index `"DriverEarningLedgerEntry_one_earning_per_payment"` on `("paymentId") WHERE "entryType" = 'EARNING'` while preserving existing ledger rows.
   - Update `driver-earnings-repository.ts` and `payment-repository.ts` (`initiateRefundRepo`) so original `EARNING` entries remain immutable and partial/full refunds append idempotent proportional `REFUND_ADJUSTMENT` entries.
   - Update `getAdminOperationsReconciliationRepo` to expose all 9 persisted financial buckets distinctly.

4. **Stage 4 & 5 — Stitch UI Audit Corrections & 11-Locale Parity**
   - Apply targeted visual polish fixes identified in Stage 1 across portal shells/headers, mobile responsiveness, card/table surfaces, contrast, and Urdu RTL (`dir="rtl"`) without altering business workflows.
   - Preserve all 11 locales (`en, hi, bn, mr, te, ta, gu, ur, kn, or, ml`) with full dictionary key parity.

5. **Stage 6–9 — Automated Tests, Browser Visual QA & Final Reports**
   - Expand unit (`tests/unit/phase12-financial.test.ts`), integration (`tests/integration/phase12-earnings-reconciliation.test.ts`), and Playwright visual QA (`tests/e2e/visual-qa.spec.ts` desktop `1440×900`, mobile `390×844`, and `/ur` RTL).
   - Run full verification (`prisma validate`, `migrate status`, `typecheck`, `lint`, `test`, `build`, `test:e2e`, `npm audit --omit=dev`).
   - Deliver `docs/DRIVERSETU_VISUAL_QA_REPORT.md`, `docs/PHASE_12_FINANCIAL_INTEGRITY_AUDIT.md`, `docs/DRIVERSETU_ROUTE_REGRESSION_REPORT.md`, `docs/PHASE_12_SECURITY_REVIEW.md`, `docs/PHASE_12_FINAL_IMPLEMENTATION_REPORT.md`, and update `docs/DESIGN_SCREEN_INVENTORY.md` + `docs/IMPLEMENTATION_ROADMAP.md` (Phase 12 status only).
