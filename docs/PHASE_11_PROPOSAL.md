# DriverSetu — Recommended Phase 11 Proposal

**Proposed Title:** Phase 11 — Security Hardening, Distributed Infrastructure & Admin RBAC Management  
**Priority Basis:** Production-readiness gaps identified in the Post-Phase-10 Audit (prioritized over new commercial features blocked by unresolved `OPEN_BUSINESS_DECISIONS.md` items).

---

## 1. Categorized Priority Breakdown

### A. Mandatory Security & Production-Readiness Fixes (In-Scope for Phase 11)
1. **Uniform API `Cache-Control: no-store` & Rate Limiting:**
   - Add `Cache-Control: no-store` to Phase 2 `/api/auth/*` and `/api/admin/users/*` routes.
   - Apply `getRateLimiter().consume(...)` to remaining mutation routes (`/api/admin/disputes/*`, `/api/admin/reviews/*`, `/api/admin/offers/*`, `/api/payments/[paymentId]/refund`, `/api/bookings/[bookingId]/cancel`).
2. **Defense-in-Depth CSRF `Origin` Verification & CSP Header:**
   - Validate `Origin` / `Referer` on state-changing `POST`/`PATCH`/`DELETE` API routes (excluding `/api/webhooks/razorpay`).
   - Add `Content-Security-Policy` header in `next.config.ts`.
3. **Distributed Rate Limiter & Private Object Storage Adapters (Credential-Gated):**
   - Implement Upstash/Redis `RateLimiter` adapter behind `RATE_LIMIT_PROVIDER=redis` (with safe fallback to `memory` in local dev).
   - Implement S3-compatible/R2 signed-URL adapter behind `STORAGE_PROVIDER=s3` for private KYC document upload/viewing (`GET /api/admin/kyc/[documentId]/url`).
4. **Audit Log Cursor Pagination:**
   - Add cursor pagination to `listUnifiedAuditLogsRepo` and `/api/admin/audit-logs`.

### B. Existing Unimplemented Non-Blocked Capability (In-Scope for Phase 11)
5. **Admin Roles & Permissions Workspace (`/[locale]/admin/roles` — Stitch `admin_portal_roles_audit_logs`):**
   - **Purpose:** Manage existing `User` admin accounts, role assignments (`UserRoleAssignment`), and account status (`ACTIVE`/`SUSPENDED`) via UI (backend `/api/admin/users/provision` and `/api/admin/users/[userId]/status` already exist from Phase 2!).
   - **Database Changes:** None required.
   - **APIs:** `GET /api/admin/users` (list admins/users with `admin:manage_roles`), reusing `POST /api/admin/users/provision` and `PATCH /api/admin/users/[userId]/status`.
   - **UI:** `/[locale]/admin/roles` linking to `/[locale]/admin/audit`.
   - **Tests:** Integration + E2E for admin role provisioning, suspension, and RBAC isolation.

### C. Deferred Capabilities (Blocked by `OPEN_BUSINESS_DECISIONS.md` — Excluded from Phase 11)
- **Driver Earnings & Payouts** (`/[locale]/driver/earnings`, `/payouts`) — Blocked by `OBD-03` (GST/TDS CA advice).
- **Customer Help & Support Center** (`/[locale]/customer/support`) — Blocked by `OBD-07` (24×7 helpline SLA).
- **Customer Loyalty & Rewards** (`/[locale]/customer/rewards`) — Pending commercial reward policy approval.
- **Aadhaar / Police / RTO Live APIs** — Blocked by `OBD-05` & `OBD-06`.
- **Admin Live Fleet Monitor** (`/[locale]/admin/fleet`) — Blocked by `OBD-08` (driver consent & privacy).
