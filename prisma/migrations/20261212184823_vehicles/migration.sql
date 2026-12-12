-- CreateEnum
CREATE TYPE "Fuel" AS ENUM ('PETROL', 'DIESEL', 'LPG', 'CNG', 'ELECTRICITY', 'HYDROGEN');

-- CreateTable
CREATE TABLE "Vehicle" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "userId" UUID NOT NULL,
    "manufacturer" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "firstRegistration" DATE,
    "licensePlate" TEXT,
    "vin" TEXT,
    "colour" TEXT,
    "createdAt" TIMESTAMP(0) NOT NULL,
    "updatedAt" TIMESTAMP(0) NOT NULL,

    CONSTRAINT "Vehicle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleFuel" (
    "vehicleId" UUID NOT NULL,
    "fuel" "Fuel" NOT NULL,

    CONSTRAINT "VehicleFuel_pkey" PRIMARY KEY ("vehicleId","fuel")
);

-- CreateTable
CREATE TABLE "Refueling" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "vehicleId" UUID NOT NULL,
    "fuel" "Fuel" NOT NULL,
    "amount" DECIMAL(8,3) NOT NULL,
    "totalCost" DECIMAL(10,2) NOT NULL,
    "odometer" INTEGER NOT NULL,
    "dateTime" TIMESTAMP(0) NOT NULL,
    "fullTank" BOOLEAN NOT NULL,
    "missed" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(0) NOT NULL,
    "updatedAt" TIMESTAMP(0) NOT NULL,

    CONSTRAINT "Refueling_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Vehicle_userId_idx" ON "Vehicle"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Refueling_vehicleId_fuel_dateTime_key" ON "Refueling"("vehicleId", "fuel", "dateTime");

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleFuel" ADD CONSTRAINT "VehicleFuel_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refueling" ADD CONSTRAINT "Refueling_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refueling" ADD CONSTRAINT "Refueling_vehicleId_fuel_fkey" FOREIGN KEY ("vehicleId", "fuel") REFERENCES "VehicleFuel"("vehicleId", "fuel") ON DELETE NO ACTION ON UPDATE CASCADE;
