import { WalletPaymentSource, UserType, type Prisma } from "@prisma/client";
import { generateMixedId } from "./generateMixedId.js";
import { normalizeIdDocumentNumber } from "./clientPayments.js";
import { prisma } from "./prisma.js";
import { allocatePaymentFifo, sumWalletPendingCop } from "./walletAllocate.js";
import { isWalletEngineEnabled } from "./walletFeature.js";

export type RegisterWalletPaymentInput = {
  userId: string;
  amountCop: number;
  paidAt?: Date;
  source: WalletPaymentSource;
  paymentMethod?: string | null;
  paymentReference?: string | null;
  registeredByUserId: string;
  notes?: string | null;
  /** Si true, también crea ClientPayment para reportes legados. */
  mirrorClientPayment?: boolean;
};

export type RegisterWalletPaymentResult = {
  paymentId: string;
  appliedCop: number;
  unallocatedCop: number;
  allocationCount: number;
  clientPaymentId: string | null;
};

async function resolveContract(userId: string) {
  return prisma.fleetContract.findUnique({
    where: { userId },
    include: { user: { include: { identityExtraction: true } } },
  });
}

export async function registerWalletPayment(
  input: RegisterWalletPaymentInput,
): Promise<RegisterWalletPaymentResult> {
  if (!isWalletEngineEnabled()) {
    throw Object.assign(new Error("Motor de cartera no activo"), { statusCode: 503 });
  }

  const amountCop = Math.round(input.amountCop);
  if (amountCop <= 0) {
    throw Object.assign(new Error("El monto debe ser mayor que cero"), { statusCode: 400 });
  }

  const contract = await resolveContract(input.userId);
  if (!contract) {
    throw Object.assign(new Error("El conductor no tiene contrato de cartera"), { statusCode: 404 });
  }

  const pending = await sumWalletPendingCop(input.userId);
  if (pending <= 0) {
    throw Object.assign(new Error("No hay obligaciones pendientes por aplicar"), { statusCode: 400 });
  }
  if (amountCop > pending) {
    throw Object.assign(
      new Error(`El monto supera el saldo pendiente (${pending.toLocaleString("es-CO")} COP)`),
      { statusCode: 400 },
    );
  }

  const paidAt = input.paidAt ?? new Date();
  const paymentId = generateMixedId();

  return prisma.$transaction(async (tx) => {
    const payment = await tx.walletPayment.create({
      data: {
        id: paymentId,
        userId: input.userId,
        contractId: contract.id,
        amountCop,
        paidAt,
        source: input.source,
        paymentMethod: input.paymentMethod?.trim() || null,
        paymentReference: input.paymentReference?.trim() || null,
        registeredByUserId: input.registeredByUserId,
        notes: input.notes?.trim() || null,
      },
    });

    const { appliedCop, unallocatedCop, allocationCount } = await allocatePaymentFifo(
      payment.id,
      input.userId,
      amountCop,
      tx,
    );

    let clientPaymentId: string | null = null;
    if (input.mirrorClientPayment !== false) {
      const idDoc = normalizeIdDocumentNumber(contract.user.identityExtraction?.idDocumentNumber ?? "");
      if (idDoc.length >= 5) {
        const clientName =
          [contract.user.identityExtraction?.firstName, contract.user.identityExtraction?.lastName]
            .filter(Boolean)
            .join(" ")
            .trim() || contract.user.email;

        const legacy = await tx.clientPayment.create({
          data: {
            id: generateMixedId(),
            idDocumentNumber: idDoc,
            idDocumentType: "CC",
            amountCop,
            paidAt,
            registeredByUserId: input.registeredByUserId,
            userId: input.userId,
            clientName,
            clientEmail: contract.user.email,
            clientPhone: contract.user.phone,
            clientAddress: null,
            paymentMethod: input.paymentMethod?.trim() || (input.source === WalletPaymentSource.WOMPI ? "wompi" : "transferencia"),
            paymentReference: input.paymentReference?.trim() || null,
            notes: input.notes?.trim() || "wallet:fifo",
            walletPaymentId: payment.id,
          },
        });
        clientPaymentId = legacy.id;
      }
    }

    return {
      paymentId: payment.id,
      appliedCop,
      unallocatedCop,
      allocationCount,
      clientPaymentId,
    };
  });
}

export async function resolveRegistrarUserId(): Promise<string> {
  const fromEnv = process.env.WOMPI_REGISTRAR_USER_ID?.trim();
  if (fromEnv) {
    const row = await prisma.user.findUnique({ where: { id: fromEnv }, select: { id: true } });
    if (row) return row.id;
  }
  const admin = await prisma.user.findFirst({
    where: { userType: { in: [UserType.ADMIN, UserType.ANALYST] } },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (!admin) throw new Error("No hay usuario ADMIN/ANALYST para registrar pagos");
  return admin.id;
}

export type WalletPaymentListItem = Prisma.WalletPaymentGetPayload<{
  include: {
    allocations: { include: { invoice: { include: { billingPeriod: true } } } };
    registeredBy: { select: { email: true } };
  };
}>;

export async function listWalletPayments(filter: {
  userId?: string;
  take?: number;
}): Promise<WalletPaymentListItem[]> {
  return prisma.walletPayment.findMany({
    where: filter.userId ? { userId: filter.userId } : undefined,
    orderBy: { paidAt: "desc" },
    take: filter.take ?? 50,
    include: {
      allocations: {
        include: {
          invoice: { include: { billingPeriod: true } },
        },
      },
      registeredBy: { select: { email: true } },
    },
  });
}