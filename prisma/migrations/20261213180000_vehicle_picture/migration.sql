-- AlterTable
ALTER TABLE "Vehicle" ADD COLUMN     "pictureId" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_pictureId_key" ON "Vehicle"("pictureId");
