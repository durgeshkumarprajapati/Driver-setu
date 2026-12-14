-- Launch features: live tracking, chat, cancellation / no-show policy, cash-dues recovery,
-- KYC file storage metadata and driver payout accounts.

-- CreateEnum
CREATE TYPE "BookingEndReason" AS ENUM ('DRIVER_DECLINED', 'CUSTOMER_CANCELLED', 'CUSTOMER_LATE_CANCELLED', 'DRIVER_CANCELLED', 'CUSTOMER_NO_SHOW', 'DRIVER_NO_SHOW', 'EXPIRED_UNANSWERED', 'PAYMENT_NOT_COMPLETED');
CREATE TYPE "NoShowParty" AS ENUM ('CUSTOMER', 'DRIVER');
CREATE TYPE "NoShowReportStatus" AS ENUM ('APPLIED', 'REVERSED');
CREATE TYPE "CancellationFeeKind" AS ENUM ('LATE_CANCEL', 'CUSTOMER_NO_SHOW');
CREATE TYPE "FeeSettlementStatus" AS ENUM ('PENDING_SETTLEMENT', 'SETTLED', 'REVERSED');

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN "endReason" "BookingEndReason";
ALTER TABLE "Booking" ADD COLUMN "cancellationFeePaise" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Booking" ADD COLUMN "pickupLat" DOUBLE PRECISION;
ALTER TABLE "Booking" ADD COLUMN "pickupLng" DOUBLE PRECISION;

ALTER TABLE "BookingPrepayment" ADD COLUMN "retainedFeePaise" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "BookingPrepayment" ADD COLUMN "refundAmountPaise" INTEGER;

ALTER TABLE "DriverEarningLedgerEntry" ADD COLUMN "cashDuesRecoveredAt" TIMESTAMP(3);
ALTER TABLE "DriverEarningLedgerEntry" ADD COLUMN "cashDuesPayoutId" TEXT;

ALTER TABLE "DriverPayout" ADD COLUMN "cashDuesRecoveredPaise" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "DriverKycDocument" ADD COLUMN "storageProvider" TEXT NOT NULL DEFAULT 'none';
ALTER TABLE "DriverKycDocument" ADD COLUMN "sha256" TEXT;

ALTER TABLE "DriverProfile" ADD COLUMN "noShowStrikes" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "BookingNoShowReport" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "party" "NoShowParty" NOT NULL,
    "reportedByUserId" TEXT NOT NULL,
    "reportedByRole" "UserRole" NOT NULL,
    "note" TEXT,
    "status" "NoShowReportStatus" NOT NULL DEFAULT 'APPLIED',
    "reversedByAdminId" TEXT,
    "reversedAt" TIMESTAMP(3),
    "reversalReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingNoShowReport_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BookingCancellationFee" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "driverProfileId" TEXT NOT NULL,
    "kind" "CancellationFeeKind" NOT NULL,
    "feePaise" INTEGER NOT NULL,
    "commissionBpsSnapshot" INTEGER NOT NULL,
    "commissionPaise" INTEGER NOT NULL,
    "driverNetPaise" INTEGER NOT NULL,
    "status" "FeeSettlementStatus" NOT NULL DEFAULT 'PENDING_SETTLEMENT',
    "payoutId" TEXT,
    "isDemoDerived" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingCancellationFee_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TripLiveLocation" (
    "tripId" TEXT NOT NULL,
    "driverProfileId" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "accuracyM" DOUBLE PRECISION,
    "headingDeg" DOUBLE PRECISION,
    "speedMps" DOUBLE PRECISION,
    "recordedAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TripLiveLocation_pkey" PRIMARY KEY ("tripId")
);

CREATE TABLE "BookingMessage" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "senderUserId" TEXT NOT NULL,
    "senderRole" "UserRole" NOT NULL,
    "body" TEXT NOT NULL,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingMessage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DriverPayoutAccount" (
    "id" TEXT NOT NULL,
    "driverProfileId" TEXT NOT NULL,
    "accountHolderName" TEXT NOT NULL,
    "accountNumberEncrypted" TEXT NOT NULL,
    "accountLast4" TEXT NOT NULL,
    "ifsc" TEXT NOT NULL,
    "upiId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DriverPayoutAccount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BookingNoShowReport_bookingId_key" ON "BookingNoShowReport"("bookingId");
CREATE INDEX "BookingNoShowReport_party_status_createdAt_idx" ON "BookingNoShowReport"("party", "status", "createdAt");
CREATE UNIQUE INDEX "BookingCancellationFee_bookingId_key" ON "BookingCancellationFee"("bookingId");
CREATE INDEX "BookingCancellationFee_driverProfileId_status_idx" ON "BookingCancellationFee"("driverProfileId", "status");
CREATE INDEX "BookingCancellationFee_payoutId_idx" ON "BookingCancellationFee"("payoutId");
CREATE INDEX "TripLiveLocation_updatedAt_idx" ON "TripLiveLocation"("updatedAt");
CREATE INDEX "BookingMessage_bookingId_createdAt_idx" ON "BookingMessage"("bookingId", "createdAt");
CREATE INDEX "BookingMessage_bookingId_senderRole_readAt_idx" ON "BookingMessage"("bookingId", "senderRole", "readAt");
CREATE UNIQUE INDEX "DriverPayoutAccount_driverProfileId_key" ON "DriverPayoutAccount"("driverProfileId");
CREATE INDEX "DriverEarningLedgerEntry_cashDuesPayoutId_idx" ON "DriverEarningLedgerEntry"("cashDuesPayoutId");

-- AddForeignKey
ALTER TABLE "DriverEarningLedgerEntry" ADD CONSTRAINT "DriverEarningLedgerEntry_cashDuesPayoutId_fkey" FOREIGN KEY ("cashDuesPayoutId") REFERENCES "DriverPayout"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "BookingNoShowReport" ADD CONSTRAINT "BookingNoShowReport_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BookingCancellationFee" ADD CONSTRAINT "BookingCancellationFee_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BookingCancellationFee" ADD CONSTRAINT "BookingCancellationFee_driverProfileId_fkey" FOREIGN KEY ("driverProfileId") REFERENCES "DriverProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BookingCancellationFee" ADD CONSTRAINT "BookingCancellationFee_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "DriverPayout"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TripLiveLocation" ADD CONSTRAINT "TripLiveLocation_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BookingMessage" ADD CONSTRAINT "BookingMessage_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DriverPayoutAccount" ADD CONSTRAINT "DriverPayoutAccount_driverProfileId_fkey" FOREIGN KEY ("driverProfileId") REFERENCES "DriverProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
