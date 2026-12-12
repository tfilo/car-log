-- AlterEnum
ALTER TYPE "EmailVerificationPurpose" ADD VALUE 'EMAIL_CHANGE';

-- AlterTable
ALTER TABLE "EmailVerificationToken" ADD COLUMN     "userId" UUID;

-- CreateIndex
CREATE INDEX "EmailVerificationToken_userId_idx" ON "EmailVerificationToken"("userId");

-- AddForeignKey
ALTER TABLE "EmailVerificationToken" ADD CONSTRAINT "EmailVerificationToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
