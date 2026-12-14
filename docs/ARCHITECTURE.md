# DriverSetu — System Architecture (Phase 0 & Phase 1)

## 1. Architectural Style: Modular Monolith
DriverSetu is built as a **Modular Monolith** on Next.js 16 App Router. We explicitly avoid microservices, separate message brokers (e.g. RabbitMQ), or premature distributed boundaries in Phase 1.

### Core Principles
1. **Domain Isolation (`src/modules/*`):** Business logic lives inside domain modules (`identity`, `customers`, `drivers`, `vehicles`, `discovery`, `bookings`, `locations`, `payments`, `notifications`, `administration`). Modules expose explicit service/use-case interfaces and do not reach into each other's internal tables without going through module boundaries.
2. **Thin Transport Layer (`src/app/*`):** Next.js Route Handlers (`app/api/*`) and Server Components/Actions validate inputs with Zod, enforce auth/RBAC, delegate to domain services, and return standardized responses. **No business logic in React components.**
3. **Shared Infrastructure (`src/shared/*`):** Cross-cutting concerns (`env`, `database`, `auth`, `errors`, `logger`, `validation`, `utils`) live in `src/shared/` and contain no domain business rules.
4. **No Direct Client DB Access:** Client Components (`'use client'`) never import Prisma or database utilities.

## 2. Repository Structure
```text
driver-setu/
├── docs/                   # Phase 0 architecture, requirements, security & roadmap docs
├── messages/               # next-intl dictionaries (11 locales: en, hi, bn, mr, te, ta, gu, ur, kn, or, ml)
├── prisma/                 # schema.prisma, migrations/, seed.ts
├── public/                 # Static assets (icons, images)
├── src/
│   ├── app/
│   │   ├── [locale]/       # Localized App Router pages (public, auth, customer, driver, admin)
│   │   └── api/            # HTTP API endpoints (e.g., /api/health)
│   ├── components/
│   │   ├── ui/             # shadcn/ui primitives styled with DriverSetu tokens
│   │   ├── layouts/        # App shell, header, locale switcher, footer
│   │   └── common/         # Loading, empty, error states, reusable patterns
│   ├── config/             # Locale definitions, navigation config, app constants
│   ├── i18n/               # next-intl routing & request configuration
│   ├── modules/            # Domain modules (added incrementally per phase)
│   ├── shared/
│   │   ├── auth/           # Role & permission architecture, session contracts
│   │   ├── database/       # Prisma 7 singleton with @prisma/adapter-pg & pg
│   │   ├── env/            # Zod-validated environment configuration
│   │   ├── errors/         # Typed AppError hierarchy & API error mapper
│   │   ├── logger/         # Structured logger with sensitive-field redaction
│   │   ├── storage/        # Private document storage conventions & contracts
│   │   ├── validation/     # Shared Zod schemas (money in paise, phone, etc.)
│   │   └── utils/          # Formatting (INR paise, dates), cn(), RTL helpers
│   └── styles/             # Tailwind CSS v4 / global theme tokens
└── tests/
    ├── unit/               # Vitest unit tests
    ├── integration/        # Vitest integration tests
    └── e2e/                # Playwright browser smoke & RTL tests
```

## 3. Database & ORM Architecture
- **Engine:** PostgreSQL 16+
- **ORM:** Prisma 7 using `@prisma/adapter-pg` and `pg` connection pool.
- **Connection Pattern:** A single centrally managed `PrismaClient` instance in `src/shared/database/prisma.ts` (with `globalThis` caching in development to prevent connection exhaustion during HMR).
- **Money Representation:** All monetary amounts (fares, commissions, taxes, payouts, refunds) are stored as `Int` (or `BigInt` for aggregate ledgers) in **paise** (`100 paise = ₹1`). Floating-point `Float`/`Double` is prohibited for currency.

## 4. Internationalization & RTL Architecture
- **Library:** `next-intl` with `[locale]` dynamic segment and middleware (`src/proxy.ts` or `src/middleware.ts` per Next.js 16 conventions).
- **Supported Locales:** `en` (default), `hi`, `bn`, `mr`, `te`, `ta`, `gu`, `ur`, `kn`, `or`, `ml`.
- **RTL Support:** `ur` sets `dir="rtl"` on `<html>`. All layout spacing, borders, and alignment use CSS logical properties (`ms-*`, `me-*`, `ps-*`, `pe-*`, `text-start`, `text-end`).
- **Dictionary Integrity:** Automated unit test validates that all 10 non-English dictionaries match the key structure of `messages/en.json`.
