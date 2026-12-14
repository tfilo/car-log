-- AlterTable
ALTER TABLE "Category" ADD COLUMN     "serviceIntervalKm" INTEGER,
ADD COLUMN     "serviceIntervalMonths" INTEGER;

-- A Service interval's parts are 1 or more when set.
ALTER TABLE "Category" ADD CONSTRAINT "Category_serviceIntervalKm_check" CHECK ("serviceIntervalKm" >= 1),
ADD CONSTRAINT "Category_serviceIntervalMonths_check" CHECK ("serviceIntervalMonths" >= 1);
