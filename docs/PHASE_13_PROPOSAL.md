# DriverSetu — Phase 13 Proposal: Async Customer Support Center, Transactional Email Transport & Full-Viewport Responsive Compliance

**Status:** PROPOSED — PLANNING ONLY (Not Implemented; Awaiting Explicit User Approval)  
**Prerequisite Baseline:** Phases 0–12 Completed (`12` Prisma migrations, `25` Vitest files / `76` tests, `402` Next.js build pages, `45` Playwright E2E checks)

---

## A. Phase Objective
Close the remaining non-OBD-blocked functional, infrastructure, and visual-QA gaps between the completed Phase 12 baseline and a commercially deployable DriverSetu marketplace:
1. Deliver the **Asynchronous Customer Help & Support Center** (Stitch screen #13 `customer_portal_help_support_center` + PRD Section 6 async ticket queue) without advertising 24×7 phone support (`OBD-07` preserved).
2. Replace the unimplemented `EMAIL_PROVIDER=smtp` / `EMAIL` channel stub with a real, fail-closed **Transactional Email Transport** for email verification, password reset, and async notifications.
3. Execute and remediate **Full-Viewport Responsive & Portal Visual QA** across `375×812`, `390×844`, `768×1024`, `1366×768`, `1440×900`, mobile landscape, and Urdu RTL (`dir="rtl"`) across all existing and new routes.

---

## B. Scope & Business Justification
| # | Capability | Traceability | Justification |
| :---: | :--- | :--- | :--- |
| 1 | **Customer Support Ticket Module (`src/modules/support/`)** | PRD §6 ("Standard async support / ticket queue"), Stitch `customer_portal_help_support_center` | Fulfills Stitch screen #13 and gives customers a persisted, auditable channel to raise trip/payment/account help tickets without violating `OBD-07`. |
| 2 | **Admin Support Triage Queue** | PRD §2 (Admin Console), PRD §6 | Enables `ADMIN` staff to review, respond to, and resolve/close customer support tickets with `AdminAuditLog` tracking. |
| 3 | **Transactional Email Transport (`EMAIL_PROVIDER=smtp`)** | Phase 2/9 `email-provider.ts` & `channel-adapter.ts`, `PRODUCTION_READINESS.md` §2 | Currently `getEmailProvider()` throws when `EMAIL_PROVIDER=smtp` and `deliverToChannel` returns `UNSUPPORTED` even if `SMTP_URL` is set. Real SMTP/HTTPS email transport unblocks production password resets, email verification, and booking/support alerts. |
| 4 | **Full-Viewport Responsive Audit & Remediation** | `DRIVERSETU_VISUAL_QA_REPORT.md` | Current Visual QA covers only 6 public routes at `1440×900` and `390×844`. Expanding to `375×812`, `768×1024`, `1366×768`, landscape, and authenticated Customer/Driver/Admin portals closes responsive compliance gaps. |

---

## C. Out of Scope (Explicitly Excluded)
- **Live Driver Payout Execution & Bank/IFSC/UPI/PAN Collection:** Blocked on `OBD-01`, `OBD-02`, `OBD-03`, and RazorpayX/Cashfree approval.
- **GST / SAC / TDS Tax Calculation & Tax Invoices:** Blocked on `OBD-03` Indian CA confirmation.
- **Aadhaar / DigiLocker / Police / RTO External Verification APIs:** Blocked on `OBD-05` & `OBD-06`.
- **24×7 Live Phone Helpline / Telephony / SOS Dispatch:** Blocked on `OBD-07`.
- **Admin Live Fleet GPS Monitor & Real-Time Location Tracking:** Blocked on `OBD-08`.
- **Referral & Loyalty Rewards (`customer_portal_referral_loyalty_rewards`):** Deferred pending approved reward rules.
- **Surge & Cancellation Penalty Enforcement:** Blocked on `OBD-09`.

---

## D. Dependencies
- **Completed Phases:** Phases 0–12 (Identity/RBAC, Customer, Booking, Trip, Payment, Notifications, Administration, CSRF/Rate-Limiting/CSP).
- **External Providers (for Email Transport):** Valid `SMTP_URL` (or configured transactional email provider credentials) for live delivery; local/CI tests continue using `TestEmailProvider` / mocked transport with fail-closed behavior when `EMAIL_PROVIDER=smtp` lacks credentials.
- **Hosting:** Vercel Hobby/Free remains strictly for non-commercial demo/evaluation only; commercial deployment requires Vercel Pro or another commercially permitted host.

---

## E. Database Design (Proposed — Do Not Create Migration Yet)
Additive migration `phase13_support_center` preserving all existing tables and rows:

1. **Enums:**
   - `SupportTicketCategory`: `BOOKING_ISSUE | PAYMENT_REFUND | DRIVER_FEEDBACK | ACCOUNT_ACCESS | SAFETY_CONCERN | OTHER`
   - `SupportTicketStatus`: `OPEN | IN_PROGRESS | WAITING_ON_CUSTOMER | RESOLVED | CLOSED`
   - `SupportTicketPriority`: `LOW | NORMAL | HIGH`
   - `SupportMessageSenderRole`: `CUSTOMER | ADMIN`
2. **Model `SupportTicket`:**
   - `id String @id @default(cuid())`
   - `ticketRef String @unique` (e.g., `SUP-YYYYMMDD-XXXXXX`)
   - `customerUserId String` (FK → `User.id`, `onDelete: Restrict`)
   - `bookingId String?` (FK → `Booking.id`, `onDelete: SetNull`)
   - `tripId String?` (FK → `Trip.id`, `onDelete: SetNull`)
   - `category SupportTicketCategory`
   - `priority SupportTicketPriority @default(NORMAL)`
   - `status SupportTicketStatus @default(OPEN)`
   - `subject String` (max 160 chars)
   - `assignedAdminUserId String?` (FK → `User.id`, `onDelete: SetNull`)
   - `resolvedAt DateTime?`
   - `createdAt DateTime @default(now())`
   - `updatedAt DateTime @updatedAt`
   - Indexes: `@@index([customerUserId, status, createdAt])`, `@@index([status, priority, createdAt])`, `@@index([bookingId])`
3. **Model `SupportTicketMessage`:**
   - `id String @id @default(cuid())`
   - `ticketId String` (FK → `SupportTicket.id`, `onDelete: Cascade`)
   - `senderUserId String` (FK → `User.id`, `onDelete: Restrict`)
   - `senderRole SupportMessageSenderRole`
   - `body String` (sanitized plain text, max 2000 chars)
   - `createdAt DateTime @default(now())`
   - Index: `@@index([ticketId, createdAt])`
4. **Transactions & Retention:**
   - Ticket creation (`SupportTicket` + initial `SupportTicketMessage` + `Notification` dispatch) executes atomically in `prisma.$transaction`.
   - Status transitions and admin replies log to `AdminAuditLog`.
   - Soft-retention via `CLOSED` status; no destructive deletes.

---

## F. API Design (Proposed — Do Not Implement Yet)
All endpoints enforce `Cache-Control: no-store`, `assertSameOriginRequest` on mutations, Zod validation, and `getRateLimiter().consume(...)`.

| Method | Endpoint | Auth / RBAC | Rate Limit | Summary |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/support/tickets` | `CUSTOMER` (`support:read_own`) | 60/min | List own support tickets (cursor-paginated) |
| `POST` | `/api/support/tickets` | `CUSTOMER` (`support:create_own`) | 10/min | Create support ticket (validates optional `bookingId`/`tripId` ownership) + initial message |
| `GET` | `/api/support/tickets/[ticketId]` | `CUSTOMER` (`support:read_own` + owner check) | 60/min | View single ticket & message thread |
| `POST` | `/api/support/tickets/[ticketId]/messages` | `CUSTOMER` (`support:create_own` + owner check) | 20/min | Append customer reply; reopens `WAITING_ON_CUSTOMER` → `OPEN` |
| `GET` | `/api/admin/support/tickets` | `ADMIN` (`support:manage_all`) | 60/min | List all tickets filtered by status/category/priority (cursor-paginated) |
| `PATCH` | `/api/admin/support/tickets/[ticketId]` | `ADMIN` (`support:manage_all`) | 30/min | Update status/priority/assignment + append optional admin reply + `AdminAuditLog` |

---

## G. UI Design (Proposed — Do Not Implement Yet)
| Route | Role | Stitch / Design Reference | Key Components & States |
| :--- | :--- | :--- | :--- |
| `/[locale]/customer/support` | `CUSTOMER` | `customer_portal_help_support_center` | Async Help & Support banner (explicitly no 24×7 phone claim), FAQ accordion, Create Ticket form (optional booking/trip selector), Ticket list + thread drawer/card, loading/empty/error/success states, 11 locales + `/ur` RTL. |
| `/[locale]/admin/support` | `ADMIN` | Admin Portal shared pattern (`#102746` Navy / `#F7F5F0` Ivory) | Status filter tabs, priority badges, ticket triage detail pane, reply & status controls, responsive mobile cards + desktop table. |

---

## H. Security
- **RBAC:** Add `support:create_own`, `support:read_own` (to `CUSTOMER`), and `support:manage_all` (to `ADMIN`) in `src/shared/auth/index.ts`.
- **Ownership:** Customer endpoints enforce `ticket.customerUserId === session.userId` and verify ownership of any linked `bookingId` or `tripId`.
- **Email Security:** Never log SMTP credentials, raw tokens, or verification links (`src/shared/logger/` redaction preserved); fail closed when `EMAIL_PROVIDER=smtp` is active without valid `SMTP_URL`.
- **CSRF & CSP:** Inherit Phase 11 `assertSameOriginRequest` and `next.config.ts` CSP headers.

---

## I. Testing Plan
- **Unit (`tests/unit/phase13-support-email.test.ts`):** Ticket state transition validation, RBAC permission checks, SMTP config fail-closed validation, `messages/*.json` 11-locale key parity.
- **Integration (`tests/integration/phase13-support.test.ts`):** PostgreSQL ticket creation + booking ownership check, customer isolation (`403` cross-customer), admin triage + `AdminAuditLog` persistence, email transport mock verification.
- **E2E & Full-Viewport Visual QA (`tests/e2e/phase13-support-responsive.spec.ts`):** End-to-end customer ticket creation → admin reply → customer verification; responsive screenshot & overflow assertions at `375×812`, `390×844`, `768×1024`, `1366×768`, `1440×900`, mobile landscape, and `/ur` RTL across public + authenticated portals.

---

## J. Recommended Implementation Sequence
1. **Step 1:** Transactional Email Transport (`src/modules/identity/infrastructure/email/` & `src/modules/notifications/infrastructure/channel-adapter.ts`) + unit tests.
2. **Step 2:** Prisma additive schema & migration (`SupportTicket`, `SupportTicketMessage`), RBAC permissions, and `src/modules/support/` domain + repository + integration tests.
3. **Step 3:** `/api/support/*` & `/api/admin/support/*` routes with CSRF, rate limiting, Zod validation, and `AdminAuditLog`.
4. **Step 4:** Localized UI (`/[locale]/customer/support`, `/[locale]/admin/support`, navigation links, all 11 `messages/*.json` dictionaries + Urdu RTL).
5. **Step 5:** Full-viewport Playwright responsive audit (`375×812`, `390×844`, `768×1024`, `1366×768`, `1440×900`, landscape, portals) and targeted CSS/layout fixes.
6. **Step 6:** Full verification (`prisma validate`, `migrate status`, `typecheck`, `lint`, `test`, `build`, `test:e2e`, `npm audit --omit=dev`).

---

## K. Acceptance Criteria & L. Risks
See [PHASE_13_ACCEPTANCE_CRITERIA.md](file:///home/ppsd-021/driver-setu/docs/PHASE_13_ACCEPTANCE_CRITERIA.md), [PHASE_13_DEPENDENCY_MATRIX.md](file:///home/ppsd-021/driver-setu/docs/PHASE_13_DEPENDENCY_MATRIX.md), and [PHASE_13_RISK_REGISTER.md](file:///home/ppsd-021/driver-setu/docs/PHASE_13_RISK_REGISTER.md).
