# DriverSetu — Phase 13 Acceptance Criteria

1. **Support Center End-to-End:**
   - Customer can create, view, and reply to support tickets (`/[locale]/customer/support`), optionally linked to their own booking/trip; cross-customer access returns `403`.
   - Admin can list, filter, reply to, and resolve/close tickets (`/[locale]/admin/support`), with `AdminAuditLog` entries recorded.
   - Zero 24×7 live phone support claims appear on the Support Center UI (`OBD-07` preserved).
2. **Transactional Email Transport:**
   - `EMAIL_PROVIDER=smtp` with valid `SMTP_URL` dispatches email verification, password reset, and `EMAIL` notification deliveries without throwing stub errors; missing `SMTP_URL` fails closed cleanly.
3. **11-Locale & RTL Parity:**
   - All 11 `messages/*.json` dictionaries pass key-parity validation; `/ur` renders `dir="rtl"` without layout breakage.
4. **Full-Viewport Responsive Compliance:**
   - Zero horizontal overflow (`scrollWidth <= innerWidth + 2`) and zero console/5xx errors across `375×812`, `390×844`, `768×1024`, `1366×768`, `1440×900`, and mobile landscape on public and portal routes.
5. **Automated Gate:**
   - `npx prisma validate`, `npx prisma migrate status`, `npm run typecheck`, `npm run lint`, `npm run test`, `npm run build`, and `npm run test:e2e` all pass.
