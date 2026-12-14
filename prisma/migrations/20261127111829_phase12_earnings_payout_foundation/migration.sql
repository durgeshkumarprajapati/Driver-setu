-- CreateEnum
CREATE TYPE "DriverEarningStatus" AS ENUM ('PENDING_SETTLEMENT', 'SETTLED', 'ADJUSTED');

-- CreateEnum
CREATE TYPE "DriverPayoutStatus" AS ENUM ('PENDING', 'PROCESSING', 'SETTLED', 'FAILED');

-- CreateTable
CREATE TABLE "DriverEarningLedgerEntry" (
    "id" TEXT NOT NULL,
    "driverProfileId" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "grossAmountPaise" INTEGER NOT NULL,
    "commissionBpsSnapshot" INTEGER NOT NULL,
    "commissionPaise" INTEGER NOT NULL,
    "driverNetPaise" INTEGER NOT NULL,
    "status" "DriverEarningStatus" NOT NULL DEFAULT 'PENDING_SETTLEMENT',
    "payoutId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DriverEarningLedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DriverPayout" (
    "id" TEXT NOT NULL,
    "payoutRef" TEXT NOT NULL,
    "driverProfileId" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" "DriverPayoutStatus" NOT NULL DEFAULT 'PENDING',
    "idempotencyKey" TEXT NOT NULL,
    "providerName" TEXT NOT NULL DEFAULT 'unconfigured',
    "providerPayoutId" TEXT,
    "failureReason" TEXT,
    "initiatedByAdminId" TEXT,
    "settledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DriverPayout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DriverEarningLedgerEntry_tripId_key" ON "DriverEarningLedgerEntry"("tripId");

-- CreateIndex
CREATE UNIQUE INDEX "DriverEarningLedgerEntry_paymentId_key" ON "DriverEarningLedgerEntry"("paymentId");

-- CreateIndex
CREATE INDEX "DriverEarningLedgerEntry_driverProfileId_status_createdAt_idx" ON "DriverEarningLedgerEntry"("driverProfileId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "DriverEarningLedgerEntry_payoutId_idx" ON "DriverEarningLedgerEntry"("payoutId");

-- CreateIndex
CREATE UNIQUE INDEX "DriverPayout_payoutRef_key" ON "DriverPayout"("payoutRef");

-- CreateIndex
CREATE UNIQUE INDEX "DriverPayout_idempotencyKey_key" ON "DriverPayout"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "DriverPayout_providerPayoutId_key" ON "DriverPayout"("providerPayoutId");

-- CreateIndex
CREATE INDEX "DriverPayout_driverProfileId_createdAt_idx" ON "DriverPayout"("driverProfileId", "createdAt");

-- CreateIndex
CREATE INDEX "DriverPayout_status_createdAt_idx" ON "DriverPayout"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "DriverEarningLedgerEntry" ADD CONSTRAINT "DriverEarningLedgerEntry_driverProfileId_fkey" FOREIGN KEY ("driverProfileId") REFERENCES "DriverProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverEarningLedgerEntry" ADD CONSTRAINT "DriverEarningLedgerEntry_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverEarningLedgerEntry" ADD CONSTRAINT "DriverEarningLedgerEntry_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverEarningLedgerEntry" ADD CONSTRAINT "DriverEarningLedgerEntry_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "DriverPayout"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverPayout" ADD CONSTRAINT "DriverPayout_driverProfileId_fkey" FOREIGN KEY ("driverProfileId") REFERENCES "DriverProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
