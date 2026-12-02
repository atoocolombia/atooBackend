import {
  WalletInvoiceLineKind,
  WalletInvoiceStatus,
  WompiPaymentKind,
  type WalletInvoice,
  type WalletInvoiceLine,
} from "@prisma/client";
import { prisma } from "./prisma.js";
import { formatServicePeriodLabel } from "./walletCalendar.js";
import { refreshWalletInvoiceStatuses } from "./walletAllocate.js";
import { loadWorkshopLinesForMonth } from "./clientWorkshopBilling.js";
import { expireAbandonedWalletWompiIntents } from "./walletWompiAbandon.js";
import { listWalletPayments } from "./walletPayments.js";
import { isWompiConfigured, isWompiPrivateApiConfigured, isWompiSandbox } from "./wompiConfig.js";
export type WalletAccountLineDto = {
  kind: string;
  label: string;
  amountCop: number;
  installmentCurrent?: number;
  installmentTotal?: number;
};

export type WalletAccountInvoiceDto = {
  id: string;
  status: WalletInvoiceStatus;
  totalDueCop: number;
  totalAllocatedCop: number;
  pendingCop: number;
  paymentDueAt: string;
  servicePeriodLabel: string;
  lines: WalletAccountLineDto[];
};

export type WalletPaymentAllocationDto = {
  invoiceId: string;
  amountCop: number;
  servicePeriodLabel: string;
};

export type WalletAccountPaymentDto = {
  id: string;
  amountCop: number;
  paidAt: string;
  source: string;
  paymentMethod: string | null;
  allocations: WalletPaymentAllocationDto[];
};

export type WalletWompiIntentDto = {
  reference: string;
  amountCop: number;
  status: string;
  createdAt: string;
  walletApplied: boolean;
};

export type WalletAccountDto = {
  engineVersion: 2;
  wompiEnabled: boolean;
  wompiSandbox: boolean;
  wompiReconcileAvailable: boolean;
  contract: {
    id: string;
    vehiclePlate: string;
    vehicleCategory: string;
    weeklyCanonCop: number;
    exemptWeeksTotal: number;
    exemptWeeksUsed: number;
    status: string;
  };
  totalPendingCop: number;
  overdueInvoicesCount: number;
  invoices: WalletAccountInvoiceDto[];
  recentPayments: WalletAccountPaymentDto[];
  recentWompiIntents: WalletWompiIntentDto[];
};

const OPEN_STATUSES: WalletInvoiceStatus[] = [
  WalletInvoiceStatus.OPEN,
  WalletInvoiceStatus.PARTIAL,
  WalletInvoiceStatus.OVERDUE,
];

function mapLine(line: WalletInvoiceLine): WalletAccountLineDto {
  return {
    kind: line.kind,
    label: line.label,
    amountCop: line.amountCop,
  };
}

function mapInvoice(
  invoice: WalletInvoice & {
    lines: WalletInvoiceLine[];
    billingPeriod: { serviceStart: Date; serviceEnd: Date; paymentDueAt: Date };
  },
): WalletAccountInvoiceDto {
  const pendingCop = Math.max(0, invoice.totalDueCop - invoice.totalAllocatedCop);
  return {
    id: invoice.id,
    status: invoice.status,
    totalDueCop: invoice.totalDueCop,
    totalAllocatedCop: invoice.totalAllocatedCop,
    pendingCop,
    paymentDueAt: invoice.billingPeriod.paymentDueAt.toISOString(),
    servicePeriodLabel: formatServicePeriodLabel(
      invoice.billingPeriod.serviceStart,
      invoice.billingPeriod.serviceEnd,
    ),
    lines: invoice.lines.sort((a, b) => a.sortOrder - b.sortOrder).map(mapLine),
  };
}

export async function buildWalletAccount(userId: string): Promise<WalletAccountDto | null> {
  await refreshWalletInvoiceStatuses(userId);
  try {
    await expireAbandonedWalletWompiIntents(userId);
  } catch (err) {
    console.warn("[wallet] expire wompi intents:", err);
  }

  const contract = await prisma.fleetContract.findUnique({
    where: { userId },
    include: {
      vehicleRate: true,
      invoices: {
        where: { status: { in: OPEN_STATUSES } },
        include: {
          lines: true,
          billingPeriod: true,
        },
        orderBy: { billingPeriod: { serviceStart: "asc" } },
      },
    },
  });

  if (!contract) return null;

  const invoices: WalletAccountInvoiceDto[] = [];
  for (const row of contract.invoices) {
    const mapped = mapInvoice(row);
    const start = row.billingPeriod.serviceStart;
    const workshopLines = await loadWorkshopLinesForMonth(userId, start.getFullYear(), start.getMonth() + 1);
    for (const w of workshopLines) {
      const match = w.installmentLabel?.match(/Cuota (\d+) de (\d+)/i);
      mapped.lines.push({
        kind: WalletInvoiceLineKind.MAINTENANCE,
        label: w.title,
        amountCop: w.amountCop,
        installmentCurrent: match ? Number(match[1]) : undefined,
        installmentTotal: match ? Number(match[2]) : undefined,
      });
    }
    mapped.lines.sort((a, b) => {
      const rank = (k: string) => (k === WalletInvoiceLineKind.WEEKLY_CANON ? 0 : 1);
      const d = rank(a.kind) - rank(b.kind);
      if (d !== 0) return d;
      return a.label.localeCompare(b.label, "es");
    });
    invoices.push(mapped);
  }
  const totalPendingCop = invoices.reduce((sum, inv) => sum + inv.pendingCop, 0);
  const overdueInvoicesCount = invoices.filter((inv) => inv.status === WalletInvoiceStatus.OVERDUE).length;

  const paymentRows = await listWalletPayments({ userId, take: 20 });
  const recentPayments: WalletAccountPaymentDto[] = paymentRows.map((p) => ({
    id: p.id,
    amountCop: p.amountCop,
    paidAt: p.paidAt.toISOString(),
    source: p.source,
    paymentMethod: p.paymentMethod,
    allocations: p.allocations.map((a) => ({
      invoiceId: a.invoiceId,
      amountCop: a.amountCop,
      servicePeriodLabel: formatServicePeriodLabel(
        a.invoice.billingPeriod.serviceStart,
        a.invoice.billingPeriod.serviceEnd,
      ),
    })),
  }));

  const wompiOn = isWompiConfigured();

  const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
  const intentRows = await prisma.wompiPaymentIntent.findMany({
    where: {
      userId,
      kind: WompiPaymentKind.WALLET_ABONO,
      createdAt: { gte: since },
    },
    orderBy: { createdAt: "desc" },
    take: 25,
    select: {
      reference: true,
      amountCop: true,
      status: true,
      createdAt: true,
      walletPaymentId: true,
    },
  });
  const recentWompiIntents: WalletWompiIntentDto[] = intentRows.map((row) => ({
    reference: row.reference,
    amountCop: row.amountCop,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    walletApplied: row.walletPaymentId != null,
  }));

  return {
    engineVersion: 2,
    wompiEnabled: wompiOn,
    wompiSandbox: wompiOn ? isWompiSandbox() : false,
    wompiReconcileAvailable: isWompiPrivateApiConfigured(),
    contract: {
      id: contract.id,
      vehiclePlate: contract.vehiclePlate,
      vehicleCategory: contract.vehicleCategory,
      weeklyCanonCop: contract.vehicleRate.weeklyCanonCop,
      exemptWeeksTotal: contract.exemptWeeksTotal,
      exemptWeeksUsed: contract.exemptWeeksUsed,
      status: contract.status,
    },
    totalPendingCop,
    overdueInvoicesCount,
    invoices,
    recentPayments,
    recentWompiIntents,
  };
}