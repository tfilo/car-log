-- CreateTable
CREATE TABLE "Category" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "vehicleId" UUID NOT NULL,
    "name" CITEXT NOT NULL,
    "createdAt" TIMESTAMP(0) NOT NULL,
    "updatedAt" TIMESTAMP(0) NOT NULL,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "vehicleId" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "description" TEXT,
    "odometer" INTEGER,
    "dateTime" TIMESTAMP(0) NOT NULL,
    "createdAt" TIMESTAMP(0) NOT NULL,
    "updatedAt" TIMESTAMP(0) NOT NULL,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Category_vehicleId_name_key" ON "Category"("vehicleId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Category_vehicleId_id_key" ON "Category"("vehicleId", "id");

-- CreateIndex
CREATE INDEX "Expense_vehicleId_dateTime_idx" ON "Expense"("vehicleId", "dateTime");

-- CreateIndex
CREATE INDEX "Expense_categoryId_idx" ON "Expense"("categoryId");

-- AddForeignKey
ALTER TABLE "Category" ADD CONSTRAINT "Category_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_vehicleId_categoryId_fkey" FOREIGN KEY ("vehicleId", "categoryId") REFERENCES "Category"("vehicleId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;
