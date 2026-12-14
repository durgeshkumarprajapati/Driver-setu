-- CreateEnum
CREATE TYPE "OAuthProvider" AS ENUM ('GOOGLE');

-- CreateEnum
CREATE TYPE "OAuthFlowPurpose" AS ENUM ('SIGN_IN', 'LINK');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuthAuditEventType" ADD VALUE 'OAUTH_ACCOUNT_LINKED';
ALTER TYPE "AuthAuditEventType" ADD VALUE 'OAUTH_ACCOUNT_UNLINKED';
ALTER TYPE "AuthAuditEventType" ADD VALUE 'OAUTH_LOGIN_FAILED';

-- AlterTable
ALTER TABLE "User" ALTER COLUMN "mobileNumber" DROP NOT NULL,
ALTER COLUMN "normalizedMobile" DROP NOT NULL;

-- CreateTable
CREATE TABLE "UserOAuthAccount" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" "OAuthProvider" NOT NULL,
    "providerSubject" TEXT NOT NULL,
    "providerEmail" TEXT NOT NULL,
    "providerEmailVerified" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserOAuthAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OAuthStateChallenge" (
    "id" TEXT NOT NULL,
    "stateHash" TEXT NOT NULL,
    "nonceHash" TEXT NOT NULL,
    "codeVerifier" TEXT NOT NULL,
    "purpose" "OAuthFlowPurpose" NOT NULL,
    "userId" TEXT,
    "browserBindingHash" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "portal" TEXT NOT NULL DEFAULT 'CUSTOMER',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OAuthStateChallenge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UserOAuthAccount_providerEmail_idx" ON "UserOAuthAccount"("providerEmail");

-- CreateIndex
CREATE UNIQUE INDEX "UserOAuthAccount_provider_providerSubject_key" ON "UserOAuthAccount"("provider", "providerSubject");

-- CreateIndex
CREATE UNIQUE INDEX "UserOAuthAccount_userId_provider_key" ON "UserOAuthAccount"("userId", "provider");

-- CreateIndex
CREATE UNIQUE INDEX "OAuthStateChallenge_stateHash_key" ON "OAuthStateChallenge"("stateHash");

-- CreateIndex
CREATE INDEX "OAuthStateChallenge_expiresAt_idx" ON "OAuthStateChallenge"("expiresAt");

-- AddForeignKey
ALTER TABLE "UserOAuthAccount" ADD CONSTRAINT "UserOAuthAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
