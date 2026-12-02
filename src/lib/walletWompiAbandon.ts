import { WompiPaymentIntentStatus, WompiPaymentKind } from "@prisma/client";
import { prisma } from "./prisma.js";
import { fulfillWompiTransaction } from "./wompiFulfillPayment.js";
import { isWompiPrivateApiConfigured } from "./wompiConfig.js";
import { listWompiTransactionsByReference } from "./wompiTransactionsApi.js";

/** Tras este tiempo sin completar checkout, el intento deja de mostrarse como "en proceso". */
export const WALLET_WOMPI_ABANDON_MS = 10 * 60 * 1000;

const TERMINAL_WOMPI = new Set(["DECLINED", "VOIDED", "ERROR", "REJECTED"]);

export async function cancelWalletWompiIntentIfPending(userId: string, reference: string): Promise<boolean> {
  const result = await prisma.wompiPaymentIntent.updateMany({
    where: {
      userId,
      reference,
      kind: WompiPaymentKind.WALLET_ABONO,
      status: WompiPaymentIntentStatus.PENDING,
      walletPaymentId: null,
    },
    data: { status: WompiPaymentIntentStatus.VOIDED },
  });
  return result.count > 0;
}

export async function expireAbandonedWalletWompiIntents(userId: string): Promise<number> {
  const cutoff = new Date(Date.now() - WALLET_WOMPI_ABANDON_MS);
  const intents = await prisma.wompiPaymentIntent.findMany({
    where: {
      userId,
      kind: WompiPaymentKind.WALLET_ABONO,
      status: WompiPaymentIntentStatus.PENDING,
      walletPaymentId: null,
      createdAt: { lt: cutoff },
    },
    take: 30,
  });

  let updated = 0;
  const canQuery = isWompiPrivateApiConfigured();

  for (const intent of intents) {
    let nextStatus: WompiPaymentIntentStatus = WompiPaymentIntentStatus.DECLINED;

    if (canQuery) {
      try {
        const txs = await listWompiTransactionsByReference(intent.reference);
        const approved = txs.find((t) => t.status === "APPROVED");
        if (approved) {
          await fulfillWompiTransaction({
            reference: intent.reference,
            wompiTransactionId: approved.id,
            status: approved.status,
            amountInCents: approved.amountInCents > 0 ? approved.amountInCents : intent.amountCop * 100,
          });
          continue;
        }
        const terminal = txs.find((t) => TERMINAL_WOMPI.has(t.status));
        if (terminal) {
          nextStatus =
            terminal.status === "VOIDED"
              ? WompiPaymentIntentStatus.VOIDED
              : WompiPaymentIntentStatus.DECLINED;
        }
      } catch {
        /* consulta puntual fallida: marcar como no completado */
      }
    }

    await prisma.wompiPaymentIntent.update({
      where: { id: intent.id },
      data: { status: nextStatus },
    });
    updated += 1;
  }

  return updated;
}