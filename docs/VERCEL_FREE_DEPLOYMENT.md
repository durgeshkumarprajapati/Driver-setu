# DriverSetu — Vercel Free (Hobby) Deployment Compatibility Guide

## 1. Commercial-Use Policy Notice (Mandatory)
- Per Vercel's Terms of Service, the **Vercel Hobby (Free) Plan** is restricted strictly to **personal and non-commercial use**.
- Running DriverSetu as a commercial marketplace violates Vercel Hobby terms and requires upgrading to **Vercel Pro** (or hosting on an equivalent commercial platform). Vercel Hobby is suitable only for **non-commercial evaluation/demo/personal staging**.

## 2. Serverless Architecture Compatibility
DriverSetu is engineered to be stateless and serverless-compatible:
- **No persistent Node.js processes**, no self-hosted RabbitMQ, and no background workers.
- **No local filesystem persistence** across requests.
- **PostgreSQL 16** (external managed Postgres such as Neon, Supabase, or RDS) is the authoritative state store via Prisma 7 `@prisma/adapter-pg` + `pg` Pool (`max: 10`).
- **Rate Limiting:** Currently uses `InMemoryRateLimiter` (`RATE_LIMIT_PROVIDER=memory`) for single-instance/dev; multi-instance serverless deployments require provisioning Upstash/Redis (`RATE_LIMIT_PROVIDER=redis`).

## 3. Deployment Prerequisites & Commands
- **Required Server Env Vars:** `DATABASE_URL`, `SESSION_SECRET` (32+ chars), `NODE_ENV=production`, `APP_ENVIRONMENT=demo`, `NEXT_PUBLIC_APP_NAME=DriverSetu`, `NEXT_PUBLIC_APP_URL=https://<your-app>.vercel.app`, `OTP_PROVIDER=test` (until SMS gateway configured), `EMAIL_PROVIDER=test` (until SMTP configured).
- **Build Command:** `npx prisma generate && npm run build`
- **Database Migration:** Run `npx prisma migrate deploy` against the target PostgreSQL database before promoting the deployment.
- **Rollback:** Promote the previous Vercel deployment in the Vercel Dashboard; avoid destructive schema migrations.

## 4. Verification Status on This Machine
- `next build` (production bundle) succeeded locally with 174 static pages + dynamic routes.
- Live deployment to Vercel was **not** executed in this session because `vercel` CLI and Vercel account credentials are not configured on this machine.
