-- Driver experience becomes "unknown until the driver enters it" instead of a silent 0.
ALTER TABLE "DriverProfile" ALTER COLUMN "experienceYears" DROP NOT NULL;
ALTER TABLE "DriverProfile" ALTER COLUMN "experienceYears" DROP DEFAULT;
-- Rows still holding the old default of 0 never had experience entered through the profile form
-- (a driver who is genuinely new must re-enter 0 explicitly); ask them to fill it in.
UPDATE "DriverProfile" SET "experienceYears" = NULL WHERE "experienceYears" = 0 AND "isDemoData" = false;
