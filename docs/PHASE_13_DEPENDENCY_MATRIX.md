# DriverSetu — Phase 13 Dependency Matrix

| Item | Depends On | Owner / Prerequisite | Blocking Status |
| :--- | :--- | :--- | :--- |
| **Async Support Center (`SupportTicket`)** | Phase 2 Identity/RBAC, Phase 4 Bookings, Phase 5 Trips, Phase 9 Notifications | None (uses existing PostgreSQL & modular monolith) | **Ready** |
| **Transactional Email Transport (`EMAIL_PROVIDER=smtp`)** | Phase 2 Email Auth & Phase 9 Channel Adapter | Code/adapter implementation ready; live delivery requires `SMTP_URL` credentials in deployment | **Ready for implementation** (live SMTP requires env credentials) |
| **Full-Viewport Responsive Audit** | Phases 1–12 UI + Playwright | None (runs locally against `next build` / `127.0.0.1:3100`) | **Ready** |
| **Live Driver Payout Execution** | Phase 12 `DriverPayout` schema | `OBD-01`, `OBD-02`, `OBD-03` (CA GST/TDS sign-off) + RazorpayX/Cashfree contract | **Blocked (Out of Scope)** |
| **Aadhaar / DigiLocker / Police / RTO** | Phase 8 KYC Workspace | `OBD-05`, `OBD-06` legal & vendor approvals | **Blocked (Out of Scope)** |
| **24×7 Phone Helpline / SOS** | Support operations | `OBD-07` staffing, telephony & SLAs | **Blocked (Out of Scope)** |
| **Live Fleet GPS Monitor** | Phase 5 Trips | `OBD-08` driver consent & privacy policy | **Blocked (Out of Scope)** |
| **Commercial Production Hosting** | Vercel / Managed Postgres / Upstash / S3 | Vercel Pro (or commercial host); Vercel Hobby is non-commercial demo only | **Deployment Prerequisite** |
