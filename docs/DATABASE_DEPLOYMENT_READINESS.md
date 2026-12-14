# DriverSetu — Database & Migration Readiness

**Audit Date:** 2026-12-01  
**Engine:** PostgreSQL 16 + Prisma 7 (`@prisma/adapter-pg`, `pg` Pool `max: 10`, `connectionTimeoutMillis: 5000`)

---

## 1. Schema & Migration Verification
- `npx prisma validate`: **PASSED** (`prisma/schema.prisma` is valid).
- `npx prisma migrate status`: **13 migrations found** in `prisma/migrations/`:
  1. `20261127084638_init`
  2. `20261127085200_phase2_identity`
  3. `20261127090201_phase3_customer_domain`
  4. `20261127091518_phase4_discovery_availability_booking`
  5. `20261127092517_phase5_trip_execution`
  6. `20261127093906_phase6_payments_razorpay`
  7. `20261127100241_phase7_google_oauth`
  8. `20261127101229_phase8_vehicles_kyc_admin`
  9. `20261127103111_phase9_operations_disputes_notifications_offers`
  10. `20261127105030_phase10_customer_onboarding`
  11. `20261127111829_phase12_earnings_payout_foundation`
  12. `20261127114500_phase12_ledger_immutability_and_refund_adjustments`
  13. `20261130120000_add_push_subscriptions` — **NOT YET APPLIED** on local DB.
- **Safety Assessment:** All migrations are additive; no destructive `DROP TABLE`, `TRUNCATE`, or `migrate reset` operations. Financial ledger immutability is enforced at DB/migration level (`phase12_ledger_immutability_and_refund_adjustments`).
- **Deploy Readiness:** Safe for `npx prisma migrate deploy` on a clean or previously migrated PostgreSQL 16 database, **provided** `20261130120000_add_push_subscriptions` is applied before serving traffic.

## 2. Managed PostgreSQL Deployment Checklist
- [ ] Provision Managed PostgreSQL 16 (Neon, Supabase, AWS RDS, or Cloud SQL) in `ap-south-1` (Mumbai) or nearest region.
- [ ] Enable SSL (`?sslmode=require`) in `DATABASE_URL`.
- [ ] Configure connection pooling (PgBouncer / Neon pooler) if scaling serverless functions, keeping Prisma `pg` pool `max` within provider limits.
- [ ] Take a pre-migration snapshot/backup before running `npx prisma migrate deploy` on any existing environment.
- [ ] Run `npx prisma migrate deploy` (never `prisma db push` or `prisma migrate reset`).
- [ ] Run `npx prisma migrate status` to confirm 0 pending migrations.
- [ ] For demo/staging only: run `npx prisma db seed` (`prisma/seed.ts`, idempotent upserts, clearly labeled `(Demo)` records).
- [ ] For rollback: revert application deployment in hosting dashboard; keep additive schema changes backward-compatible rather than running destructive down-migrations.
