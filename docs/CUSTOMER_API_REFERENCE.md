# DriverSetu — Customer API Reference (Phase 3)

All endpoints require an authenticated `CUSTOMER` session (`ds_session` cookie) and return `Cache-Control: no-store`. Unauthenticated calls return `401`; non-customer roles (e.g. `DRIVER`) return `403`.

| Method | Endpoint | Permission | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/customer/profile` | `customer:read:self` | Get current customer's profile & completion |
| `PATCH` | `/api/customer/profile` | `customer:update:self` | Update allowed profile fields (rate-limited) |
| `GET` | `/api/customer/locations` | `customer:read:self` | List customer's saved locations |
| `POST` | `/api/customer/locations` | `customer:update:self` | Create saved location (rate-limited) |
| `GET` | `/api/customer/locations/[locationId]` | `customer:read:self` | Get owned saved location by ID |
| `PATCH` | `/api/customer/locations/[locationId]` | `customer:update:self` | Update owned saved location |
| `DELETE` | `/api/customer/locations/[locationId]` | `customer:update:self` | Delete owned saved location |
| `POST` | `/api/customer/locations/[locationId]/default` | `customer:update:self` | Atomically set default saved location |
| `GET` | `/api/customer/preferences` | `customer:read:self` | Get customer preferences & locale |
| `PATCH` | `/api/customer/preferences` | `customer:update:self` | Update preferences & sync `preferredLocale` |
