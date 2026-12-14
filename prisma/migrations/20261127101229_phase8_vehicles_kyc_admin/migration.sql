-- CreateEnum
CREATE TYPE "VehicleTransmission" AS ENUM ('MANUAL', 'AUTOMATIC');

-- CreateEnum
CREATE TYPE "VehicleCategory" AS ENUM ('HATCHBACK', 'SEDAN', 'SUV', 'LUXURY');

-- CreateEnum
CREATE TYPE "VehicleFuelType" AS ENUM ('PETROL', 'DIESEL', 'CNG', 'ELECTRIC', 'HYBRID');

-- CreateEnum
CREATE TYPE "KycDocumentType" AS ENUM ('DRIVING_LICENSE', 'IDENTITY_PROOF', 'ADDRESS_PROOF', 'POLICE_CLEARANCE');

-- CreateEnum
CREATE TYPE "KycDocumentStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "CustomerVehicle" (
    "id" TEXT NOT NULL,
    "customerProfileId" TEXT NOT NULL,
    "nickname" TEXT NOT NULL,
    "makeModel" TEXT NOT NULL,
    "registrationNumber" TEXT NOT NULL,
    "transmission" "VehicleTransmission" NOT NULL,
    "category" "VehicleCategory" NOT NULL,
    "fuelType" "VehicleFuelType" NOT NULL DEFAULT 'PETROL',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerVehicle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DriverKycDocument" (
    "id" TEXT NOT NULL,
    "driverProfileId" TEXT NOT NULL,
    "documentType" "KycDocumentType" NOT NULL,
    "documentNumberMasked" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "status" "KycDocumentStatus" NOT NULL DEFAULT 'PENDING',
    "rejectionReason" TEXT,
    "reviewedByAdminId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DriverKycDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminAuditLog" (
    "id" TEXT NOT NULL,
    "adminUserId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "metadataJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CustomerVehicle_customerProfileId_isDefault_idx" ON "CustomerVehicle"("customerProfileId", "isDefault");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerVehicle_customerProfileId_registrationNumber_key" ON "CustomerVehicle"("customerProfileId", "registrationNumber");

-- CreateIndex
CREATE UNIQUE INDEX "DriverKycDocument_storageKey_key" ON "DriverKycDocument"("storageKey");

-- CreateIndex
CREATE INDEX "DriverKycDocument_driverProfileId_documentType_status_idx" ON "DriverKycDocument"("driverProfileId", "documentType", "status");

-- CreateIndex
CREATE INDEX "DriverKycDocument_status_createdAt_idx" ON "DriverKycDocument"("status", "createdAt");

-- CreateIndex
CREATE INDEX "AdminAuditLog_adminUserId_createdAt_idx" ON "AdminAuditLog"("adminUserId", "createdAt");

-- CreateIndex
CREATE INDEX "AdminAuditLog_targetType_targetId_idx" ON "AdminAuditLog"("targetType", "targetId");

-- AddForeignKey
ALTER TABLE "CustomerVehicle" ADD CONSTRAINT "CustomerVehicle_customerProfileId_fkey" FOREIGN KEY ("customerProfileId") REFERENCES "CustomerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverKycDocument" ADD CONSTRAINT "DriverKycDocument_driverProfileId_fkey" FOREIGN KEY ("driverProfileId") REFERENCES "DriverProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Enforce at most one default vehicle per customer atomically
CREATE UNIQUE INDEX "CustomerVehicle_one_default_per_customer" ON "CustomerVehicle" ("customerProfileId") WHERE "isDefault" = true;
