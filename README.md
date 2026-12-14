# DriverSetu

India-first professional driver-booking marketplace where customers book verified professional drivers to operate the **customer's own vehicle** (not a taxi/cab marketplace).

> **Current Status:** Phase 0 (Requirements & Design Audit) and Phase 1 (Project Foundation) only. Booking, payment, and KYC workflows are **not** implemented yet.

## Tech Stack
- **Framework:** Next.js 16 (App Router), React 19, TypeScript (`strict: true`)
- **Styling & UI:** Tailwind CSS v4, shadcn/ui primitives, DriverSetu Heritage Mobility tokens
- **Internationalization:** `next-intl` (11 locales: `en`, `hi`, `bn`, `mr`, `te`, `ta`, `gu`, `ur` RTL, `kn`, `or`, `ml`)
- **Database:** PostgreSQL 16+ with Prisma 7 (`@prisma/adapter-pg` + `pg`)
- **Validation & Security:** Zod, central env validation, structured logger with sensitive-field redaction, secure HTTP headers
- **Testing:** Vitest (unit/integration) & Playwright (E2E/RTL smoke tests)

## Getting Started

### 1. Configure Environment
```bash
cp .env.example .env
```
Update `DATABASE_URL` in `.env` if you are not using the included Docker Compose PostgreSQL service.

### 2. Start PostgreSQL (Local Docker)
```bash
docker compose up -d
```
This starts PostgreSQL 16 on `localhost:5434` matching the default `DATABASE_URL` in `.env.example`.

### 3. Generate Prisma Client, Run Migrations & Seed Demo Data
```bash
npm run db:generate
npm run db:migrate
npm run db:seed
```

### 4. Run Development Server
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) (redirects to `/en`). Visit `/ur` to inspect Urdu RTL layout.

## Quality Checks
```bash
npm run typecheck
npm run lint
npm run test
npm run build
npm run test:e2e
```

## Documentation (`docs/`)
- [Product Requirements](docs/PRODUCT_REQUIREMENTS.md)
- [Design & Screen Inventory](docs/DESIGN_SCREEN_INVENTORY.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Security Requirements](docs/SECURITY_REQUIREMENTS.md)
- [Booking & Trip Lifecycle](docs/BOOKING_LIFECYCLE.md)
- [Open Business Decisions](docs/OPEN_BUSINESS_DECISIONS.md)
- [Implementation Roadmap](docs/IMPLEMENTATION_ROADMAP.md)
