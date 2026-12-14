# DriverSetu — Trip Domain Architecture (Phase 5)

## 1. Module Structure (`src/modules/trip/`)
```text
src/modules/trip/
├── domain/
│   ├── trip-transition.ts  # State machine & TripDto
│   └── trip-otp.ts         # 4-digit CSPRNG OTP, HMAC-SHA256 hash, AES-256-GCM customer encryption
├── validation/
│   └── trip-schema.ts      # Strict 4-digit OTP input schema
├── infrastructure/
│   └── trip-repository.ts  # Serializable transactions, OTP verification, immutable TripEvent writes
├── application/
│   └── trip-service.ts
├── presentation/
│   ├── trip-timeline.tsx
│   ├── customer-trip-detail-panel.tsx
│   └── driver-trip-detail-panel.tsx
└── index.ts
```

## 2. Boundary with Booking Module
- Accepting a `REQUESTED` booking (`driverAcceptBookingRepo`) atomically creates a 1-to-1 `Trip` (`status: ACCEPTED_PENDING_START`) and `TripEvent(TRIP_CREATED)`.
- `Booking` retains `REQUESTED | ACCEPTED | REJECTED | CANCELLED`; `Trip` owns `ACCEPTED_PENDING_START | DRIVER_EN_ROUTE | DRIVER_ARRIVED | TRIP_IN_PROGRESS | TRIP_COMPLETED`.
