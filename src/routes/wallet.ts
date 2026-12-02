import { Router } from "express";
import { buildWalletAccount } from "../lib/walletAccount.js";
import { isWalletEngineEnabled } from "../lib/walletFeature.js";
import { createWalletWompiWidgetSession } from "../lib/walletWompi.js";
import { cancelWalletWompiIntentIfPending } from "../lib/walletWompiAbandon.js";
import { reconcileWalletWompiPaymentsForUser } from "../lib/walletWompiReconcile.js";
import { isWompiPrivateApiConfigured } from "../lib/wompiConfig.js";
import { prisma } from "../lib/prisma.js";
import { WompiPaymentIntentStatus, WompiPaymentKind } from "@prisma/client";
import { requireAuth, requireRole } from "../middleware/auth.js";

async function reconcileWalletWompiIfNeeded(userId: string): Promise<void> {
  if (!isWompiPrivateApiConfigured()) return;

  const pendingCount = await prisma.wompiPaymentIntent.count({
    where: {
      userId,
      kind: WompiPaymentKind.WALLET_ABONO,
      walletPaymentId: null,
      status: {
        in: [
          WompiPaymentIntentStatus.PENDING,
          WompiPaymentIntentStatus.VOIDED,
          WompiPaymentIntentStatus.ERROR,
          WompiPaymentIntentStatus.APPROVED,
        ],
      },
    },
  });
  if (pendingCount === 0) return;

  try {
    await reconcileWalletWompiPaymentsForUser(userId);
  } catch (err) {
    console.warn("[wompi] reconcile en GET account:", err);
  }
}

export const walletRouter = Router();

walletRouter.use(requireAuth, requireRole("USER", "ADMIN"));

walletRouter.get("/account", async (req, res, next) => {
  try {
    if (!isWalletEngineEnabled()) {
      res.status(404).json({ error: "Motor de cartera no está activo en este entorno" });
      return;
    }

    const userId = req.auth!.id;
    await reconcileWalletWompiIfNeeded(userId);

    const account = await buildWalletAccount(userId);
    if (!account) {
      res.status(404).json({
        error: "No tienes contrato de cartera activo. Si acabas de incorporarte, contacta a atoo.",
      });
      return;
    }

    res.json({ account });
  } catch (err) {
    next(err);
  }
});

/** Wompi: abono parcial o total contra saldo pendiente (FIFO al confirmar webhook). */
walletRouter.post("/wompi/session", async (req, res, next) => {
  try {
    if (!isWalletEngineEnabled()) {
      res.status(404).json({ error: "Motor de cartera no está activo en este entorno" });
      return;
    }

    const { amountCop, redirectUrl } = req.body as { amountCop?: number | string; redirectUrl?: string };
    const parsedAmount =
      amountCop == null || amountCop === ""
        ? undefined
        : typeof amountCop === "number"
          ? amountCop
          : Number(amountCop);

    if (parsedAmount != null && (!Number.isFinite(parsedAmount) || parsedAmount <= 0)) {
      res.status(400).json({ error: "amountCop inválido" });
      return;
    }

    const session = await createWalletWompiWidgetSession(req.auth!.id, parsedAmount, redirectUrl);
    res.status(201).json(session);
  } catch (err) {
    const statusCode =
      err && typeof err === "object" && "statusCode" in err && typeof (err as { statusCode: number }).statusCode === "number"
        ? (err as { statusCode: number }).statusCode
        : 500;
    const message = err instanceof Error ? err.message : "No se pudo iniciar el pago";
    if (statusCode < 500) {
      res.status(statusCode).json({ error: message });
      return;
    }
    next(err);
  }
});

walletRouter.post("/wompi/cancel", async (req, res, next) => {
  try {
    if (!isWalletEngineEnabled()) {
      res.status(404).json({ error: "Motor de cartera no está activo en este entorno" });
      return;
    }
    const { reference } = req.body as { reference?: string };
    if (!reference?.trim()) {
      res.status(400).json({ error: "reference requerido" });
      return;
    }
    const cancelled = await cancelWalletWompiIntentIfPending(req.auth!.id, reference.trim());
    res.json({ cancelled });
  } catch (err) {
    next(err);
  }
});

/** Reintenta conciliar abonos Wompi si el webhook no llegó (requiere llave privada en el servidor). */
walletRouter.post("/wompi/reconcile", async (req, res, next) => {
  try {
    if (!isWalletEngineEnabled()) {
      res.status(404).json({ error: "Motor de cartera no está activo en este entorno" });
      return;
    }

    const userId = req.auth!.id;
    const summary = await reconcileWalletWompiPaymentsForUser(userId);
    const account = await buildWalletAccount(userId);
    res.json({ reconcile: summary, account });
  } catch (err) {
    next(err);
  }
});