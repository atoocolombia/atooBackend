import { WalletInvoiceStatus, type Prisma } from "@prisma/client";
import { generateMixedId } from "./generateMixedId.js";
import { prisma } from "./prisma.js";
import { deriveInvoiceStatus } from "./walletInvoicing.js";

type Tx = Prisma.TransactionClient;

function invoicePending(invoice: { totalDueCop: number; totalAllocatedCop: number }): number {
  return Math.max(0, invoice.totalDueCop - invoice.totalAllocatedCop);
}

export async function syncWalletInvoiceStatus(invoiceId: string, tx: Tx = prisma): Promise<void> {
  const invoice = await tx.walletInvoice.findUnique({
    where: { id: invoiceId },
    include: { billingPeriod: true },
  });
  if (!invoice || invoice.status === WalletInvoiceStatus.VOID) return;

  const status = deriveInvoiceStatus({
    totalDueCop: invoice.totalDueCop,
    totalAllocatedCop: invoice.totalAllocatedCop,
    paymentDueAt: invoice.billingPeriod.paymentDueAt,
  });

  if (status !== invoice.status) {
    await tx.walletInvoice.update({
      where: { id: invoiceId },
      data: { status, updatedAt: new Date() },
    });
  }
}

/** Recalcula OVERDUE / OPEN según vencimiento (sin cambiar asignaciones). */
export async function refreshWalletInvoiceStatuses(userId?: string): Promise<number> {
  const invoices = await prisma.walletInvoice.findMany({
    where: {
      ...(userId ? { userId } : {}),
      status: {
        in: [WalletInvoiceStatus.OPEN, WalletInvoiceStatus.PARTIAL, WalletInvoiceStatus.OVERDUE],
      },
    },
    include: { billingPeriod: true },
  });

  let updated = 0;
  for (const invoice of invoices) {
    const next = deriveInvoiceStatus({
      totalDueCop: invoice.totalDueCop,
      totalAllocatedCop: invoice.totalAllocatedCop,
      paymentDueAt: invoice.billingPeriod.paymentDueAt,
    });
    if (next !== invoice.status) {
      await prisma.walletInvoice.update({
        where: { id: invoice.id },
        data: { status: next },
      });
      updated += 1;
    }
  }
  return updated;
}

/**
 * Aplica un monto a obligaciones pendientes del conductor (más antigua primero).
 * Devuelve el monto que no pudo aplicarse (si excede la deuda).
 */
export async function allocatePaymentFifo(
  paymentId: string,
  userId: string,
  amountCop: number,
  tx: Tx = prisma,
): Promise<{ appliedCop: number; unallocatedCop: number; allocationCount: number }> {
  if (amountCop <= 0) {
    return { appliedCop: 0, unallocatedCop: 0, allocationCount: 0 };
  }

  const invoices = await tx.walletInvoice.findMany({
    where: {
      userId,
      status: {
        in: [WalletInvoiceStatus.OPEN, WalletInvoiceStatus.PARTIAL, WalletInvoiceStatus.OVERDUE],
      },
    },
    include: { billingPeriod: true },
    orderBy: { billingPeriod: { serviceStart: "asc" } },
  });

  let remaining = amountCop;
  let appliedCop = 0;
  let allocationCount = 0;

  for (const invoice of invoices) {
    if (remaining <= 0) break;
    const pending = invoicePending(invoice);
    if (pending <= 0) continue;

    const slice = Math.min(remaining, pending);
    await tx.walletPaymentAllocation.create({
      data: {
        id: generateMixedId(),
        paymentId,
        invoiceId: invoice.id,
        amountCop: slice,
      },
    });

    const newAllocated = invoice.totalAllocatedCop + slice;
    await tx.walletInvoice.update({
      where: { id: invoice.id },
      data: {
        totalAllocatedCop: newAllocated,
        updatedAt: new Date(),
      },
    });
    await syncWalletInvoiceStatus(invoice.id, tx);

    remaining -= slice;
    appliedCop += slice;
    allocationCount += 1;
  }

  return { appliedCop, unallocatedCop: remaining, allocationCount };
}

export async function sumWalletPendingCop(userId: string): Promise<number> {
  const rows = await prisma.walletInvoice.findMany({
    where: {
      userId,
      status: {
        in: [WalletInvoiceStatus.OPEN, WalletInvoiceStatus.PARTIAL, WalletInvoiceStatus.OVERDUE],
      },
    },
    select: { totalDueCop: true, totalAllocatedCop: true },
  });
  return rows.reduce((sum, row) => sum + invoicePending(row), 0);
}