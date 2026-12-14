# DriverSetu — Payment Domain Architecture (Phase 6)

## 1. Module Structure (`src/modules/payment/`)
```text
src/modules/payment/
├── domain/
│   └── payment-rules.ts                # State machine, integer paise calculation, refund bounds
├── validation/
│   └── payment-schema.ts               # Strict Zod schemas (rejects browser-supplied amountPaise)
├── infrastructure/
│   ├── providers/payment-provider.ts   # PaymentProvider interface + RazorpayProvider + TestPaymentProvider
│   └── payment-repository.ts           # Serializable transactions, idempotency, webhooks, refunds
├── application/
│   └── payment-service.ts
├── presentation/
│   ├── customer-payments-panel.tsx
│   └── customer-trip-payment-action.tsx
└── index.ts
```

## 2. Pricing & Scope Boundary
- **Server-Side Calculation:** Payment amount (`amountPaise`) is calculated strictly on the server from `SystemSetting` (`pricing.demo.city_hourly_base_paise` × `booking.durationHours`) and persisted in `pricingSnapshotJson`.
- **Unresolved Decisions Preserved:** Commission (`5%` vs `15%`), GST, TDS, driver wallets, and payouts remain out of scope and unhardcoded per `OPEN_BUSINESS_DECISIONS.md`.
