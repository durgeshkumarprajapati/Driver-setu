-- Full-fare prepayment at booking (refunded in full on reject/cancel, converted to Payment at completion).
CREATE TYPE "BookingPrepaymentStatus" AS ENUM ('CREATED', 'CAPTURED', 'REFUND_PENDING', 'REFUNDED', 'EXPIRED');

ALTER TABLE "Booking" ADD COLUMN "prepayRequired" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "BookingPrepayment" (
  "id" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "customerUserId" TEXT NOT NULL,
  "amountPaise" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "status" "BookingPrepaymentStatus" NOT NULL DEFAULT 'CREATED',
  "provider" TEXT NOT NULL,
  "providerOrderId" TEXT,
  "providerPaymentId" TEXT,
  "providerRefundId" TEXT,
  "pricingSnapshotJson" JSONB NOT NULL,
  "capturedAt" TIMESTAMP(3),
  "refundedAt" TIMESTAMP(3),
  "refundReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BookingPrepayment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BookingPrepayment_amount_positive" CHECK ("amountPaise" > 0)
);

CREATE UNIQUE INDEX "BookingPrepayment_bookingId_key" ON "BookingPrepayment"("bookingId");
CREATE UNIQUE INDEX "BookingPrepayment_providerOrderId_key" ON "BookingPrepayment"("providerOrderId");
CREATE UNIQUE INDEX "BookingPrepayment_providerPaymentId_key" ON "BookingPrepayment"("providerPaymentId");
CREATE INDEX "BookingPrepayment_status_createdAt_idx" ON "BookingPrepayment"("status", "createdAt");
CREATE INDEX "BookingPrepayment_customerUserId_status_idx" ON "BookingPrepayment"("customerUserId", "status");

ALTER TABLE "BookingPrepayment" ADD CONSTRAINT "BookingPrepayment_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
