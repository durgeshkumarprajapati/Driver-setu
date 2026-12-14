# DriverSetu — Phase 13 Risk Register

| ID | Risk | Severity | Mitigation |
| :--- | :--- | :---: | :--- |
| **R-13-01** | Support Center interpreted by users as 24×7 live phone/emergency helpline (`OBD-07`) | High | Explicitly label async response expectations, exclude phone/SOS dispatch UI, and reuse existing emergency disclaimer. |
| **R-13-02** | SMTP transport introduces blocking latency or leaks tokens in serverless routes | High | Enforce strict connection/send timeouts, fail closed when unconfigured, and keep logger redaction on all tokens/credentials. |
| **R-13-03** | Cross-tenant ticket/booking IDOR (`bookingId` / `tripId` attached to another customer's ticket) | High | Verify `booking.customerUserId === session.userId` and `trip.booking.customerUserId === session.userId` server-side before linking. |
| **R-13-04** | Tablet (`768×1024`) or small mobile (`375×812`) table/header overflow on admin/portal pages | Medium | Add Playwright viewport assertions + screenshots for all 5 viewports and wrap tables/grids in responsive containers. |
| **R-13-05** | `effect <=3.22.0` CLI-only audit advisory in `prisma -> @prisma/config` | Low | Documented CLI-only boundary in `PHASE_12_SECURITY_REVIEW.md`; do not import `effect` in runtime handlers. |
