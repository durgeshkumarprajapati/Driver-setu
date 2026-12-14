-- Records that (and which version of) the Terms and Privacy Policy a user accepted at sign-up.
ALTER TABLE "User" ADD COLUMN "termsAcceptedAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "termsVersion" TEXT;
