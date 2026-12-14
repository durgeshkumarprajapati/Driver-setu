-- CreateEnum
CREATE TYPE "SavedLocationLabel" AS ENUM ('HOME', 'WORK', 'OTHER');

-- CreateEnum
CREATE TYPE "CommunicationChannel" AS ENUM ('EMAIL', 'SMS', 'WHATSAPP');

-- CreateEnum
CREATE TYPE "TimeDisplayFormat" AS ENUM ('HOUR_12', 'HOUR_24');

-- AlterTable
ALTER TABLE "CustomerProfile" ADD COLUMN     "profilePhotoKey" TEXT;

-- CreateTable
CREATE TABLE "CustomerSavedLocation" (
    "id" TEXT NOT NULL,
    "customerProfileId" TEXT NOT NULL,
    "label" "SavedLocationLabel" NOT NULL DEFAULT 'HOME',
    "customLabel" TEXT,
    "contactName" TEXT,
    "contactMobile" TEXT,
    "addressLine1" TEXT NOT NULL,
    "addressLine2" TEXT,
    "landmark" TEXT,
    "area" TEXT,
    "city" TEXT NOT NULL,
    "district" TEXT,
    "state" TEXT NOT NULL,
    "pinCode" TEXT,
    "country" TEXT NOT NULL DEFAULT 'IN',
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerSavedLocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerPreference" (
    "id" TEXT NOT NULL,
    "customerProfileId" TEXT NOT NULL,
    "preferredChannel" "CommunicationChannel" NOT NULL DEFAULT 'EMAIL',
    "emailNotifications" BOOLEAN NOT NULL DEFAULT true,
    "smsNotifications" BOOLEAN NOT NULL DEFAULT true,
    "whatsappNotifications" BOOLEAN NOT NULL DEFAULT false,
    "bookingUpdatesEnabled" BOOLEAN NOT NULL DEFAULT true,
    "marketingConsent" BOOLEAN NOT NULL DEFAULT false,
    "timeDisplayFormat" "TimeDisplayFormat" NOT NULL DEFAULT 'HOUR_12',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerPreference_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CustomerSavedLocation_customerProfileId_isDefault_idx" ON "CustomerSavedLocation"("customerProfileId", "isDefault");

-- CreateIndex
CREATE INDEX "CustomerSavedLocation_customerProfileId_createdAt_idx" ON "CustomerSavedLocation"("customerProfileId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerPreference_customerProfileId_key" ON "CustomerPreference"("customerProfileId");

-- AddForeignKey
ALTER TABLE "CustomerSavedLocation" ADD CONSTRAINT "CustomerSavedLocation_customerProfileId_fkey" FOREIGN KEY ("customerProfileId") REFERENCES "CustomerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerPreference" ADD CONSTRAINT "CustomerPreference_customerProfileId_fkey" FOREIGN KEY ("customerProfileId") REFERENCES "CustomerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Enforce at most one default saved location per customer atomically
CREATE UNIQUE INDEX "CustomerSavedLocation_one_default_per_customer" ON "CustomerSavedLocation" ("customerProfileId") WHERE "isDefault" = true;
