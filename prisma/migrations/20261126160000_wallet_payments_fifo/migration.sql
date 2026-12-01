-- CreateEnum
CREATE TYPE "WalletPaymentSource" AS ENUM ('WOMPI', 'MANUAL');

-- AlterEnum
ALTER TYPE "WompiPaymentKind" ADD VALUE 'WALLET_ABONO';

-- AlterTable
ALTER TABLE "ClientPayment" ADD COLUMN "walletPaymentId" TEXT;

-- AlterTable
ALTER TABLE "WompiPaymentIntent" ADD COLUMN "walletPaymentId" TEXT;

-- CreateTable
CREATE TABLE "WalletPayment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "amountCop" INTEGER NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "source" "WalletPaymentSource" NOT NULL,
    "paymentMethod" TEXT,
    "paymentReference" TEXT,
    "registeredByUserId" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WalletPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WalletPaymentAllocation" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amountCop" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalletPaymentAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ClientPayment_walletPaymentId_key" ON "ClientPayment"("walletPaymentId");

-- CreateIndex
CREATE UNIQUE INDEX "WompiPaymentIntent_walletPaymentId_key" ON "WompiPaymentIntent"("walletPaymentId");

-- CreateIndex
CREATE INDEX "WalletPayment_userId_paidAt_idx" ON "WalletPayment"("userId", "paidAt" DESC);

-- CreateIndex
CREATE INDEX "WalletPayment_contractId_idx" ON "WalletPayment"("contractId");

-- CreateIndex
CREATE INDEX "WalletPayment_registeredByUserId_idx" ON "WalletPayment"("registeredByUserId");

-- CreateIndex
CREATE INDEX "WalletPaymentAllocation_paymentId_idx" ON "WalletPaymentAllocation"("paymentId");

-- CreateIndex
CREATE INDEX "WalletPaymentAllocation_invoiceId_idx" ON "WalletPaymentAllocation"("invoiceId");

-- AddForeignKey
ALTER TABLE "ClientPayment" ADD CONSTRAINT "ClientPayment_walletPaymentId_fkey" FOREIGN KEY ("walletPaymentId") REFERENCES "WalletPayment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WompiPaymentIntent" ADD CONSTRAINT "WompiPaymentIntent_walletPaymentId_fkey" FOREIGN KEY ("walletPaymentId") REFERENCES "WalletPayment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletPayment" ADD CONSTRAINT "WalletPayment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletPayment" ADD CONSTRAINT "WalletPayment_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "FleetContract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletPayment" ADD CONSTRAINT "WalletPayment_registeredByUserId_fkey" FOREIGN KEY ("registeredByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletPaymentAllocation" ADD CONSTRAINT "WalletPaymentAllocation_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "WalletPayment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletPaymentAllocation" ADD CONSTRAINT "WalletPaymentAllocation_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "WalletInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;