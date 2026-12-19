-- AlterTable
ALTER TABLE "Refueling" ADD COLUMN     "latitude" DECIMAL(8,6),
ADD COLUMN     "longitude" DECIMAL(9,6);

-- A Location has both parts or neither, each within its range. Both IS NOT NULL tests are needed: with one part
-- missing, the range test alone is NULL, which a CHECK lets through.
ALTER TABLE "Refueling" ADD CONSTRAINT "Refueling_location_check" CHECK (
    ("latitude" IS NULL AND "longitude" IS NULL)
    OR ("latitude" IS NOT NULL AND "longitude" IS NOT NULL
        AND "latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180)
);
