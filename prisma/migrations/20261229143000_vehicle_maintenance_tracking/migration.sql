-- CreateEnum
CREATE TYPE "VehicleOdometerSource" AS ENUM ('CLIENT', 'ANALYST');

-- CreateTable
CREATE TABLE "VehicleOdometerReading" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "odometerKm" INTEGER NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL,
    "source" "VehicleOdometerSource" NOT NULL DEFAULT 'CLIENT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VehicleOdometerReading_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleMaintenanceEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "planItemKey" TEXT NOT NULL,
    "performedAt" TIMESTAMP(3) NOT NULL,
    "odometerKm" INTEGER,
    "notes" TEXT,
    "registeredByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VehicleMaintenanceEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VehicleOdometerReading_userId_recordedAt_idx" ON "VehicleOdometerReading"("userId", "recordedAt" DESC);

-- CreateIndex
CREATE INDEX "VehicleMaintenanceEvent_userId_performedAt_idx" ON "VehicleMaintenanceEvent"("userId", "performedAt" DESC);

-- CreateIndex
CREATE INDEX "VehicleMaintenanceEvent_userId_planItemKey_idx" ON "VehicleMaintenanceEvent"("userId", "planItemKey");

-- AddForeignKey
ALTER TABLE "VehicleOdometerReading" ADD CONSTRAINT "VehicleOdometerReading_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleMaintenanceEvent" ADD CONSTRAINT "VehicleMaintenanceEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleMaintenanceEvent" ADD CONSTRAINT "VehicleMaintenanceEvent_registeredByUserId_fkey" FOREIGN KEY ("registeredByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;