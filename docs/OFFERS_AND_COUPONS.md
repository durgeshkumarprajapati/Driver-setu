# DriverSetu — Offers & Coupons Architecture

## 1. Data Model
- **`OfferCoupon`**: Stores `code` (`@unique`, normalized uppercase), `title`, `description`, `discountType` (`PERCENTAGE` in basis points `1..5000` or `FIXED_PAISE`), `discountValue`, `minBookingPaise`, `maxDiscountPaise`, `maxTotalUses`, `usedCount`, `perCustomerLimit`, `validFrom`, `validUntil`, `isActive`.
- **`CouponRedemption`**: Links `couponId`, `customerUserId`, `paymentId` (`@unique`), and integer `discountPaise`.

## 2. Server-Side Monetary & Concurrency Controls
- **No Browser-Trusted Discounts**: Final payable `amountPaise` is always computed server-side in `createPaymentForCompletedTripRepo` using integer paise (`calculateCouponDiscountPaise`), preserving a minimum `100` paise (`INR 1`) gateway floor.
- **Concurrent Over-Redemption Protection**: `redeemCouponInTx` runs inside a `Serializable` Prisma transaction and performs an atomic conditional update (`usedCount < maxTotalUses`) before creating `CouponRedemption`.
- **No Retroactive Discounts**: Coupons apply only at payment creation time and never alter already-created or captured payments or Razorpay verification/webhook behavior.
- **Admin Governance**: Admins manage offers at `/[locale]/admin/offers` (`offer:manage_all`), with all creations and activations/deactivations recorded in `AdminAuditLog`. No hardcoded promotional discounts are seeded.
