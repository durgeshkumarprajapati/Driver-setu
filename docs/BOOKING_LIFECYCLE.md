# DriverSetu — Booking & Trip Lifecycle Specification (Phase 0)

> **Status:** Specification only (Phase 0). Booking, payment, and OTP workflows are **not** implemented in Phase 1.

## 1. Core Entities Involved
- **Customer** (`CUSTOMER` role)
- **CustomerVehicle** (owned by Customer; transmission: `MANUAL` | `AUTOMATIC`, category: `HATCHBACK` | `SEDAN` | `SUV` | `LUXURY`)
- **Driver** (`DRIVER` role, must be `KYC_VERIFIED` and `AVAILABLE` to accept bookings)
- **Booking** (represents the service contract for a driver to operate the customer's vehicle)
- **PaymentIntent / Transaction** (Razorpay order & payment state, stored in integer paise)

## 2. State Machine

```text
DRAFT ──▶ PENDING_PAYMENT ──▶ REQUESTED ──▶ ACCEPTED ──▶ DRIVER_EN_ROUTE ──▶ ARRIVED
                                  │            │                │               │
                                  ▼            ▼                ▼               ▼
                              EXPIRED      DECLINED        CANCELLED       CANCELLED
                                                                                │
   COMPLETED ◀── END_OTP_VERIFIED ◀── IN_PROGRESS ◀── START_OTP_VERIFIED ◀──────┘
       │
       ▼
   DISPUTED ──▶ RESOLVED / REFUNDED
```

## 3. State Descriptions & Server Guards
1. **`DRAFT`**: Customer selects vehicle, pickup address, trip type (City Hourly / Outstation / Scheduled), and duration. Server computes estimated fare in **integer paise** from configurable pricing rules.
2. **`PENDING_PAYMENT`** *(if prepaid/authorization)*: Razorpay order created on server. Verified via server-side webhook/signature before advancing.
3. **`REQUESTED`**: Booking broadcast/assigned to selected driver(s). Driver has a configurable acceptance window before transitioning to `EXPIRED`.
4. **`ACCEPTED`**: Driver accepts. Server generates a time-bound **Start OTP** (stored hashed on server, exposed only to the Customer's authenticated session).
5. **`DRIVER_EN_ROUTE` / `ARRIVED`**: Driver marks en-route and arrival at customer pickup.
6. **`START_OTP_VERIFIED` → `IN_PROGRESS`**: Driver enters the Start OTP provided verbally by the Customer. **Server verifies OTP**; upon success, trip timer starts (`startedAt` recorded in UTC).
7. **`IN_PROGRESS` → `COMPLETED`**: At destination/end of duty, Customer receives **End OTP** from server. Driver enters End OTP; **server verifies OTP**, records `endedAt`, computes final fare (including any overtime/night/outstation allowances in integer paise), and triggers settlement/payout calculation.
8. **`CANCELLED` / `DECLINED` / `EXPIRED`**: Terminal pre-trip states with configurable cancellation fee rules.
9. **`DISPUTED`**: Raised by Customer or Driver; routed to Admin Disputes Queue.

## 4. Invariants
- A Driver cannot start a trip without server-side Start OTP verification.
- A Driver cannot have two overlapping `IN_PROGRESS` trips simultaneously.
- All timestamps are stored in UTC and formatted in `Asia/Kolkata` (`IST`) or user-appropriate format in the UI.
- All fare calculations happen on the server in integer paise; client-displayed estimates are never trusted for billing.
