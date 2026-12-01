-- CreateEnum
CREATE TYPE "FleetVehicleCategory" AS ENUM ('NAMMI', 'CAMIONETA', 'OTHER');

-- CreateEnum
CREATE TYPE "FleetContractStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'ENDED');

-- CreateEnum
CREATE TYPE "WalletInvoiceStatus" AS ENUM ('OPEN', 'PARTIAL', 'PAID', 'OVERDUE', 'VOID');

-- CreateEnum
CREATE TYPE "WalletInvoiceLineKind" AS ENUM ('WEEKLY_CANON', 'OVERSPEED_KM', 'ACCESSORY', 'MAINTENANCE', 'FINE', 'OTHER');

-- CreateTable
CREATE TABLE "VehicleRate" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "vehicleCategory" "FleetVehicleCategory" NOT NULL,
    "weeklyCanonCop" INTEGER NOT NULL,
    "includedKm" INTEGER NOT NULL DEFAULT 5500,
    "extraKmRateCop" INTEGER NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validTo" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VehicleRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FleetContract" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "vehiclePlate" TEXT NOT NULL,
    "vehicleCategory" "FleetVehicleCategory" NOT NULL,
    "vehicleRateId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "status" "FleetContractStatus" NOT NULL DEFAULT 'ACTIVE',
    "exemptWeeksTotal" INTEGER NOT NULL DEFAULT 4,
    "exemptWeeksUsed" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FleetContract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingPeriod" (
    "id" TEXT NOT NULL,
    "serviceStart" TIMESTAMP(3) NOT NULL,
    "serviceEnd" TIMESTAMP(3) NOT NULL,
    "paymentDueAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WalletInvoice" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "billingPeriodId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "WalletInvoiceStatus" NOT NULL DEFAULT 'OPEN',
    "totalDueCop" INTEGER NOT NULL,
    "totalAllocatedCop" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WalletInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WalletInvoiceLine" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "kind" "WalletInvoiceLineKind" NOT NULL,
    "label" TEXT NOT NULL,
    "amountCop" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalletInvoiceLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VehicleRate_code_key" ON "VehicleRate"("code");

-- CreateIndex
CREATE INDEX "VehicleRate_vehicleCategory_active_idx" ON "VehicleRate"("vehicleCategory", "active");

-- CreateIndex
CREATE UNIQUE INDEX "FleetContract_userId_key" ON "FleetContract"("userId");

-- CreateIndex
CREATE INDEX "FleetContract_vehiclePlate_idx" ON "FleetContract"("vehiclePlate");

-- CreateIndex
CREATE INDEX "FleetContract_status_idx" ON "FleetContract"("status");

-- CreateIndex
CREATE UNIQUE INDEX "BillingPeriod_serviceStart_key" ON "BillingPeriod"("serviceStart");

-- CreateIndex
CREATE INDEX "BillingPeriod_paymentDueAt_idx" ON "BillingPeriod"("paymentDueAt");

-- CreateIndex
CREATE UNIQUE INDEX "WalletInvoice_contractId_billingPeriodId_key" ON "WalletInvoice"("contractId", "billingPeriodId");

-- CreateIndex
CREATE INDEX "WalletInvoice_userId_status_idx" ON "WalletInvoice"("userId", "status");

-- CreateIndex
CREATE INDEX "WalletInvoice_billingPeriodId_idx" ON "WalletInvoice"("billingPeriodId");

-- CreateIndex
CREATE INDEX "WalletInvoiceLine_invoiceId_idx" ON "WalletInvoiceLine"("invoiceId");

-- AddForeignKey
ALTER TABLE "FleetContract" ADD CONSTRAINT "FleetContract_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FleetContract" ADD CONSTRAINT "FleetContract_vehicleRateId_fkey" FOREIGN KEY ("vehicleRateId") REFERENCES "VehicleRate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletInvoice" ADD CONSTRAINT "WalletInvoice_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "FleetContract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletInvoice" ADD CONSTRAINT "WalletInvoice_billingPeriodId_fkey" FOREIGN KEY ("billingPeriodId") REFERENCES "BillingPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletInvoice" ADD CONSTRAINT "WalletInvoice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletInvoiceLine" ADD CONSTRAINT "WalletInvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "WalletInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;