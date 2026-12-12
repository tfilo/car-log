-- AlterTable
ALTER TABLE "User" ADD COLUMN "passwordSetAt" TIMESTAMP(0);

-- Every existing User chose their own password at Registration.
UPDATE "User" SET "passwordSetAt" = "createdAt";
