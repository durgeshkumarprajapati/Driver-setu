# DriverSetu — Booking, Discovery & Availability API Reference (Phase 4)

| Method | Endpoint | Permission | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/discovery/drivers` | Public / Auth | Search eligible drivers with filters & pagination |
| `GET` | `/api/discovery/drivers/[driverId]` | Public / Auth | Get eligible driver's public profile |
| `GET` | `/api/driver/availability` | `driver:availability:manage` | List driver's own availability slots |
| `POST` | `/api/driver/availability` | `driver:availability:manage` | Create non-overlapping availability slot |
| `PATCH` | `/api/driver/availability/[availabilityId]` | `driver:availability:manage` | Update owned availability slot |
| `DELETE` | `/api/driver/availability/[availabilityId]` | `driver:availability:manage` | Delete owned availability slot |
| `GET` | `/api/bookings` | `customer:read:self` | List authenticated customer's bookings |
| `POST` | `/api/bookings` | `booking:create` | Create idempotent booking request (rate-limited) |
| `GET` | `/api/bookings/[bookingId]` | `booking:read_own` | Get booking (customer owner or assigned driver) |
| `POST` | `/api/bookings/[bookingId]/cancel` | `booking:cancel_own` | Customer cancels eligible booking |
| `GET` | `/api/driver/bookings` | `booking:respond_assigned` | List driver's incoming/assigned bookings |
| `POST` | `/api/driver/bookings/[bookingId]/accept` | `booking:respond_assigned` | Driver accepts `REQUESTED` booking |
| `POST` | `/api/driver/bookings/[bookingId]/reject` | `booking:respond_assigned` | Driver rejects `REQUESTED` booking |
