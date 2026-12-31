-- CreateTable
CREATE TABLE "LoginLimit" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "key" TEXT NOT NULL,
    "failedAt" TIMESTAMP(0)[],
    "waitMinutes" INTEGER,
    "refusedUntil" TIMESTAMP(0),
    "expiresAt" TIMESTAMP(0) NOT NULL,

    CONSTRAINT "LoginLimit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LoginLimit_key_key" ON "LoginLimit"("key");
