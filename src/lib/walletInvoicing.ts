import {
  FleetContractStatus,
  WalletInvoiceLineKind,
  WalletInvoiceStatus,
  type FleetContract,
} from "@prisma/client";
import { generateMixedId } from "./generateMixedId.js";
import { prisma } from "./prisma.js";
import { resolveWeeklyBillingWindow } from "./walletCalendar.js";

export type GenerateWeeklyInvoicesResult = {
  billingPeriodId: string;
  serviceStart: string;
  paymentDueAt: string;
  created: number;
  skipped: number;
  contractIds: string[];
};

function remainingDue(invoice: { totalDueCop: number; totalAllocatedCop: number }): number {
  return Math.max(0, invoice.totalDueCop - invoice.totalAllocatedCop);
}

export function deriveInvoiceStatus(input: {
  totalDueCop: number;
  totalAllocatedCop: number;
  paymentDueAt: Date;
  now?: Date;
}): WalletInvoiceStatus {
  const pending = remainingDue(input);
  if (pending <= 0) return WalletInvoiceStatus.PAID;
  if (input.totalAllocatedCop > 0) {
    const now = input.now ?? new Date();
    if (now.getTime() > input.paymentDueAt.getTime()) return WalletInvoiceStatus.OVERDUE;
    return WalletInvoiceStatus.PARTIAL;
  }
  const now = input.now ?? new Date();
  if (now.getTime() > input.paymentDueAt.getTime()) return WalletInvoiceStatus.OVERDUE;
  return WalletInvoiceStatus.OPEN;
}

async function upsertBillingPeriod(window = resolveWeeklyBillingWindow()) {
  const existing = await prisma.billingPeriod.findUnique({
    where: { serviceStart: window.serviceStart },
  });
  if (existing) return existing;

  return prisma.billingPeriod.create({
    data: {
      id: generateMixedId(),
      serviceStart: window.serviceStart,
      serviceEnd: window.serviceEnd,
      paymentDueAt: window.paymentDueAt,
    },
  });
}

async function createInvoiceForContract(
  contract: FleetContract & { vehicleRate: { weeklyCanonCop: number; label: string } },
  billingPeriodId: string,
  paymentDueAt: Date,
): Promise<"created" | "skipped"> {
  const existing = await prisma.walletInvoice.findUnique({
    where: {
      contractId_billingPeriodId: {
        contractId: contract.id,
        billingPeriodId,
      },
    },
  });
  if (existing) return "skipped";

  const weeklyCanonCop = contract.vehicleRate.weeklyCanonCop;
  const invoiceId = generateMixedId();
  const status = deriveInvoiceStatus({
    totalDueCop: weeklyCanonCop,
    totalAllocatedCop: 0,
    paymentDueAt,
  });

  await prisma.walletInvoice.create({
    data: {
      id: invoiceId,
      contractId: contract.id,
      billingPeriodId,
      userId: contract.userId,
      status,
      totalDueCop: weeklyCanonCop,
      totalAllocatedCop: 0,
      lines: {
        create: {
          id: generateMixedId(),
          kind: WalletInvoiceLineKind.WEEKLY_CANON,
          label: `Canon semanal · ${contract.vehicleRate.label}`,
          amountCop: weeklyCanonCop,
          sortOrder: 0,
        },
      },
    },
  });

  return "created";
}

export async function generateWeeklyInvoices(referenceDate?: Date): Promise<GenerateWeeklyInvoicesResult> {
  const window = resolveWeeklyBillingWindow(referenceDate ?? new Date());
  const period = await upsertBillingPeriod(window);

  const contracts = await prisma.fleetContract.findMany({
    where: { status: FleetContractStatus.ACTIVE },
    include: { vehicleRate: true },
  });

  let created = 0;
  let skipped = 0;
  const contractIds: string[] = [];

  for (const contract of contracts) {
    if (contract.startedAt.getTime() > window.serviceEnd.getTime()) {
      skipped += 1;
      continue;
    }
    const result = await createInvoiceForContract(contract, period.id, period.paymentDueAt);
    if (result === "created") {
      created += 1;
      contractIds.push(contract.id);
    } else {
      skipped += 1;
    }
  }

  return {
    billingPeriodId: period.id,
    serviceStart: period.serviceStart.toISOString(),
    paymentDueAt: period.paymentDueAt.toISOString(),
    created,
    skipped,
    contractIds,
  };
}