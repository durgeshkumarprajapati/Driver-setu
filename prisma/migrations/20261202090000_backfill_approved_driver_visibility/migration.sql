-- Data-only backfill (no schema change).
-- Before this release, KYC approval set onboardingStatus = APPROVED but never set the two flags that
-- customer discovery and booking require, so approved drivers stayed invisible. Approval now sets
-- them (see reviewKycDocumentRepo); this aligns drivers that were approved earlier.
-- Suspended drivers (status SUSPENDED) and non-ACTIVE accounts are untouched. Safe to re-run.
UPDATE "DriverProfile" AS dp
SET "isOperationallyEligible" = true,
    "isPublicVisible" = true,
    "updatedAt" = CURRENT_TIMESTAMP
FROM "User" AS u
WHERE u."id" = dp."userId"
  AND u."status" = 'ACTIVE'
  AND dp."onboardingStatus" = 'APPROVED'
  AND (dp."isOperationallyEligible" = false OR dp."isPublicVisible" = false);
