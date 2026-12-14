# DriverSetu — Performance Audit

## 1. Database & Query Efficiency
- **Indexes:** Composite indexes added on `Notification(recipientUserId, isRead, createdAt)`, `NotificationDelivery(status, createdAt)`, `TripDispute(status, createdAt)`, `TripReview(driverProfileId, moderationStatus, createdAt)`, `OfferCoupon(isActive, validFrom, validUntil)`, and `CouponRedemption(couponId, customerUserId)`.
- **Pagination:** Notifications use cursor-based pagination (`take: limit + 1`) to avoid `OFFSET` scans on growing notification tables.
- **Connection Pooling:** Prisma 7 `@prisma/adapter-pg` uses a bounded `pg` Pool (`max: 10`), compatible with serverless Postgres pooling.
- **Concurrency:** `withSerializableRetry` handles PostgreSQL `40001` write conflicts cleanly with bounded exponential backoff.

## 2. Next.js & Client Bundle Boundaries
- All portal pages (`/customer/*`, `/driver/*`, `/admin/*`) fetch initial state in Server Components (`force-dynamic`) and pass serialized DTOs to small `'use client'` interactive panels, minimizing client-side JavaScript.
- Public marketing, login, and `/offline` routes are statically prerendered across all 11 locales (328 static pages in `next build`).

## 3. Known Serverless Considerations
- `InMemoryRateLimiter` (`RATE_LIMIT_PROVIDER=memory`) is single-instance only; multi-instance production deployments on Vercel require external Redis/Upstash (`RATE_LIMIT_PROVIDER=redis`).
