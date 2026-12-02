import { WompiPaymentIntentStatus, WompiPaymentKind } from "@prisma/client";
import { prisma } from "./prisma.js";
import { fulfillWompiTransaction } from "./wompiFulfillPayment.js";
import { isWompiPrivateApiConfigured } from "./wompiConfig.js";
import { listWompiTransactionsByReference } from "./wompiTransactionsApi.js";

export type WalletWompiReconcileResult = {
  scanned: number;
  fulfilled: number;
  pendingExternal: number;
  errors: string[];
  privateApiConfigured: boolean;
};

/**
 * Si el webhook no llegó, consulta Wompi por referencia y concilia abonos aprobados.
 */
export async function reconcileWalletWompiPaymentsForUser(userId: string): Promise<WalletWompiReconcileResult> {
  const privateApiConfigured = isWompiPrivateApiConfigured();
  const result: WalletWompiReconcileResult = {
    scanned: 0,
    fulfilled: 0,
    pendingExternal: 0,
    errors: [],
    privateApiConfigured,
  };

  if (!privateApiConfigured) {
    return result;
  }

  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const intents = await prisma.wompiPaymentIntent.findMany({
    where: {
      userId,
      kind: WompiPaymentKind.WALLET_ABONO,
      walletPaymentId: null,
      createdAt: { gte: since },
      status: {
        in: [
          WompiPaymentIntentStatus.PENDING,
          WompiPaymentIntentStatus.ERROR,
          WompiPaymentIntentStatus.APPROVED,
        ],
      },
    },
    orderBy: { createdAt: "desc" },
    take: 15,
  });

  for (const intent of intents) {
    result.scanned += 1;
    try {
      const txs = await listWompiTransactionsByReference(intent.reference);
      const approved = txs.find((t) => t.status === "APPROVED");
      if (!approved) {
        if (txs.length === 0) {
          // Sesión creada en atoo pero el usuario no llegó a pagar en Wompi (normal, no es error de UI).
          continue;
        }
        const anyPending = txs.some((t) => t.status === "PENDING");
        const terminal = txs.find((t) => t.status !== "PENDING");
        if (anyPending && !terminal) {
          result.pendingExternal += 1;
          continue;
        }
        if (terminal) {
          await fulfillWompiTransaction({
            reference: intent.reference,
            wompiTransactionId: terminal.id,
            status: terminal.status,
            amountInCents: terminal.amountInCents > 0 ? terminal.amountInCents : intent.amountCop * 100,
          });
        }
        continue;
      }

      await fulfillWompiTransaction({
        reference: intent.reference,
        wompiTransactionId: approved.id,
        status: approved.status,
        amountInCents: approved.amountInCents > 0 ? approved.amountInCents : intent.amountCop * 100,
      });
      result.fulfilled += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[wompi reconcile] ${intent.reference}: ${msg}`);
    }
  }

  return result;
}