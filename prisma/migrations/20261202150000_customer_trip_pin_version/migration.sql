-- AlterTable
ALTER TABLE "CustomerProfile" ADD COLUMN     "tripPinChangedAt" TIMESTAMP(3),
ADD COLUMN     "tripPinVersion" INTEGER NOT NULL DEFAULT 0;
