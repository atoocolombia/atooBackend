-- AlterTable
ALTER TABLE "VehicleOdometerReading" ADD COLUMN "registeredByUserId" TEXT;
ALTER TABLE "VehicleOdometerReading" ADD COLUMN "correctsReadingId" TEXT;
ALTER TABLE "VehicleOdometerReading" ADD COLUMN "voidedAt" TIMESTAMP(3);
ALTER TABLE "VehicleOdometerReading" ADD COLUMN "voidReason" TEXT;

-- AddForeignKey
ALTER TABLE "VehicleOdometerReading" ADD CONSTRAINT "VehicleOdometerReading_registeredByUserId_fkey" FOREIGN KEY ("registeredByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleOdometerReading" ADD CONSTRAINT "VehicleOdometerReading_correctsReadingId_fkey" FOREIGN KEY ("correctsReadingId") REFERENCES "VehicleOdometerReading"("id") ON DELETE SET NULL ON UPDATE CASCADE;