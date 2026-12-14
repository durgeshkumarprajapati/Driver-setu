-- CreateEnum
CREATE TYPE "AvailabilityStatus" AS ENUM ('AVAILABLE', 'UNAVAILABLE');

-- CreateEnum
CREATE TYPE "BookingType" AS ENUM ('HOURLY', 'HALF_DAY', 'FULL_DAY', 'OUTSTATION');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('REQUESTED', 'ACCEPTED', 'REJECTED', 'CANCELLED');

-- AlterTable
ALTER TABLE "DriverProfile" ADD COLUMN     "bio" TEXT,
ADD COLUMN     "displayName" TEXT,
ADD COLUMN     "experienceYears" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "isDemoData" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isOperationallyEligible" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isPublicVisible" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "languagesSpoken" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "profilePhotoKey" TEXT,
ADD COLUMN     "transmissionExpertise" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "DriverServiceArea" (
    "id" TEXT NOT NULL,
    "driverProfileId" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "area" TEXT,
    "state" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DriverServiceArea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DriverAvailability" (
    "id" TEXT NOT NULL,
    "driverProfileId" TEXT NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "status" "AvailabilityStatus" NOT NULL DEFAULT 'AVAILABLE',
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DriverAvailability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Booking" (
    "id" TEXT NOT NULL,
    "bookingRef" TEXT NOT NULL,
    "customerUserId" TEXT NOT NULL,
    "driverProfileId" TEXT NOT NULL,
    "bookingType" "BookingType" NOT NULL,
    "status" "BookingStatus" NOT NULL DEFAULT 'REQUESTED',
    "pickupLocationId" TEXT,
    "pickupAddressText" TEXT NOT NULL,
    "pickupCity" TEXT NOT NULL,
    "destinationText" TEXT,
    "scheduledStartAt" TIMESTAMP(3) NOT NULL,
    "scheduledEndAt" TIMESTAMP(3) NOT NULL,
    "durationHours" INTEGER NOT NULL,
    "customerNotes" TEXT,
    "rejectionReason" TEXT,
    "cancellationReason" TEXT,
    "cancelledByRole" "UserRole",
    "respondedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "isDemoData" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookingAuditEvent" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "fromStatus" "BookingStatus",
    "toStatus" "BookingStatus" NOT NULL,
    "reason" TEXT,
    "correlationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingAuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookingIdempotencyKey" (
    "id" TEXT NOT NULL,
    "customerUserId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingIdempotencyKey_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DriverServiceArea_city_area_idx" ON "DriverServiceArea"("city", "area");

-- CreateIndex
CREATE UNIQUE INDEX "DriverServiceArea_driverProfileId_city_area_key" ON "DriverServiceArea"("driverProfileId", "city", "area");

-- CreateIndex
CREATE INDEX "DriverAvailability_driverProfileId_startAt_endAt_idx" ON "DriverAvailability"("driverProfileId", "startAt", "endAt");

-- CreateIndex
CREATE UNIQUE INDEX "Booking_bookingRef_key" ON "Booking"("bookingRef");

-- CreateIndex
CREATE INDEX "Booking_customerUserId_createdAt_idx" ON "Booking"("customerUserId", "createdAt");

-- CreateIndex
CREATE INDEX "Booking_driverProfileId_status_scheduledStartAt_idx" ON "Booking"("driverProfileId", "status", "scheduledStartAt");

-- CreateIndex
CREATE INDEX "BookingAuditEvent_bookingId_createdAt_idx" ON "BookingAuditEvent"("bookingId", "createdAt");

-- CreateIndex
CREATE INDEX "BookingIdempotencyKey_createdAt_idx" ON "BookingIdempotencyKey"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "BookingIdempotencyKey_customerUserId_idempotencyKey_key" ON "BookingIdempotencyKey"("customerUserId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "DriverProfile_isOperationallyEligible_isPublicVisible_prima_idx" ON "DriverProfile"("isOperationallyEligible", "isPublicVisible", "primaryCity");

-- AddForeignKey
ALTER TABLE "DriverServiceArea" ADD CONSTRAINT "DriverServiceArea_driverProfileId_fkey" FOREIGN KEY ("driverProfileId") REFERENCES "DriverProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverAvailability" ADD CONSTRAINT "DriverAvailability_driverProfileId_fkey" FOREIGN KEY ("driverProfileId") REFERENCES "DriverProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_customerUserId_fkey" FOREIGN KEY ("customerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_driverProfileId_fkey" FOREIGN KEY ("driverProfileId") REFERENCES "DriverProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingAuditEvent" ADD CONSTRAINT "BookingAuditEvent_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Enable btree_gist for temporal exclusion constraints
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Prevent overlapping availability windows for the same driver
ALTER TABLE "DriverAvailability"
  ADD CONSTRAINT "DriverAvailability_no_overlapping_windows"
  EXCLUDE USING gist (
    "driverProfileId" WITH =,
    tsrange("startAt", "endAt", '[)') WITH &&
  );

-- Prevent overlapping active bookings (REQUESTED or ACCEPTED) for the same driver
ALTER TABLE "Booking"
  ADD CONSTRAINT "Booking_no_overlapping_active_driver_slot"
  EXCLUDE USING gist (
    "driverProfileId" WITH =,
    tsrange("scheduledStartAt", "scheduledEndAt", '[)') WITH &&
  )
  WHERE ("status" IN ('REQUESTED', 'ACCEPTED'));
