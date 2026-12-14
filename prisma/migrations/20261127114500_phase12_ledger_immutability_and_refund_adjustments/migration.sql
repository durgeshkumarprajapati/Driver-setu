-- CreateEnum
CREATE TYPE "DriverEarningEntryType" AS ENUM ('EARNING', 'REFUND_ADJUSTMENT');

-- DropIndex
DROP INDEX "DriverEarningLedgerEntry_paymentId_key";

-- DropIndex
DROP INDEX "DriverEarningLedgerEntry_tripId_key";

-- AlterTable
ALTER TABLE "DriverEarningLedgerEntry" ADD COLUMN     "entryType" "DriverEarningEntryType" NOT NULL DEFAULT 'EARNING',
ADD COLUMN     "isDemoDerived" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "parentEntryId" TEXT,
ADD COLUMN     "pricingSettingKey" TEXT NOT NULL DEFAULT 'pricing.demo.platform_commission_bps',
ADD COLUMN     "refundId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "DriverEarningLedgerEntry_refundId_key" ON "DriverEarningLedgerEntry"("refundId");

-- CreateIndex
CREATE INDEX "DriverEarningLedgerEntry_tripId_createdAt_idx" ON "DriverEarningLedgerEntry"("tripId", "createdAt");

-- CreateIndex
CREATE INDEX "DriverEarningLedgerEntry_paymentId_entryType_idx" ON "DriverEarningLedgerEntry"("paymentId", "entryType");

-- CreateIndex
CREATE INDEX "DriverEarningLedgerEntry_parentEntryId_idx" ON "DriverEarningLedgerEntry"("parentEntryId");

-- CreateIndex
CREATE INDEX "DriverEarningLedgerEntry_isDemoDerived_status_idx" ON "DriverEarningLedgerEntry"("isDemoDerived", "status");

-- AddForeignKey
ALTER TABLE "DriverEarningLedgerEntry" ADD CONSTRAINT "DriverEarningLedgerEntry_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverEarningLedgerEntry" ADD CONSTRAINT "DriverEarningLedgerEntry_parentEntryId_fkey" FOREIGN KEY ("parentEntryId") REFERENCES "DriverEarningLedgerEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Enforce at most one primary EARNING row per payment while allowing append-only REFUND_ADJUSTMENT rows
CREATE UNIQUE INDEX "DriverEarningLedgerEntry_one_earning_per_payment" ON "DriverEarningLedgerEntry"("paymentId") WHERE "entryType" = 'EARNING';
