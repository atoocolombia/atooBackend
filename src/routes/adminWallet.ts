import { FleetContractStatus, FleetVehicleCategory, WalletPaymentSource } from "@prisma/client";
import { Router } from "express";
import { generateMixedId } from "../lib/generateMixedId.js";
import { prisma } from "../lib/prisma.js";
import { refreshWalletInvoiceStatuses } from "../lib/walletAllocate.js";
import { isWalletEngineEnabled } from "../lib/walletFeature.js";
import { generateWeeklyInvoices } from "../lib/walletInvoicing.js";
import { listWalletPayments, registerWalletPayment } from "../lib/walletPayments.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

export const adminWalletRouter = Router();

adminWalletRouter.use(requireAuth, requireRole("ADMIN", "ANALYST"));

function assertEngine(res: import("express").Response): boolean {
  if (isWalletEngineEnabled()) return true;
  res.status(503).json({ error: "Activa WALLET_ENGINE_V1 en el servidor para usar cartera" });
  return false;
}

adminWalletRouter.post("/generate-invoices", async (req, res, next) => {
  try {
    if (!assertEngine(res)) return;
    const referenceDate =
      typeof req.body?.referenceDate === "string" ? new Date(req.body.referenceDate) : undefined;
    if (referenceDate && Number.isNaN(referenceDate.getTime())) {
      res.status(400).json({ error: "referenceDate inválida" });
      return;
    }
    const result = await generateWeeklyInvoices(referenceDate);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

adminWalletRouter.get("/rates", async (_req, res, next) => {
  try {
    if (!assertEngine(res)) return;
    const rows = await prisma.vehicleRate.findMany({ orderBy: { validFrom: "desc" } });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

adminWalletRouter.post("/rates", async (req, res, next) => {
  try {
    if (!assertEngine(res)) return;
    const {
      code,
      label,
      vehicleCategory,
      weeklyCanonCop,
      includedKm,
      extraKmRateCop,
      validFrom,
    } = req.body as {
      code?: string;
      label?: string;
      vehicleCategory?: string;
      weeklyCanonCop?: number;
      includedKm?: number;
      extraKmRateCop?: number;
      validFrom?: string;
    };

    if (!code?.trim() || !label?.trim() || !vehicleCategory || weeklyCanonCop == null || extraKmRateCop == null) {
      res.status(400).json({
        error: "Requiere code, label, vehicleCategory, weeklyCanonCop, extraKmRateCop",
      });
      return;
    }
    if (!(vehicleCategory in FleetVehicleCategory)) {
      res.status(400).json({ error: "vehicleCategory inválido (NAMMI, CAMIONETA, OTHER)" });
      return;
    }

    const rate = await prisma.vehicleRate.create({
      data: {
        id: generateMixedId(),
        code: code.trim(),
        label: label.trim(),
        vehicleCategory: vehicleCategory as FleetVehicleCategory,
        weeklyCanonCop: Math.round(weeklyCanonCop),
        includedKm: includedKm != null ? Math.round(includedKm) : 5500,
        extraKmRateCop: Math.round(extraKmRateCop),
        validFrom: validFrom ? new Date(validFrom) : new Date(),
      },
    });
    res.status(201).json(rate);
  } catch (err) {
    next(err);
  }
});

adminWalletRouter.post("/contracts", async (req, res, next) => {
  try {
    if (!assertEngine(res)) return;
    const {
      userId,
      vehiclePlate,
      vehicleCategory,
      vehicleRateId,
      startedAt,
      exemptWeeksTotal,
    } = req.body as {
      userId?: string;
      vehiclePlate?: string;
      vehicleCategory?: string;
      vehicleRateId?: string;
      startedAt?: string;
      exemptWeeksTotal?: number;
    };

    if (!userId?.trim() || !vehiclePlate?.trim() || !vehicleCategory || !vehicleRateId?.trim()) {
      res.status(400).json({ error: "Requiere userId, vehiclePlate, vehicleCategory, vehicleRateId" });
      return;
    }
    if (!(vehicleCategory in FleetVehicleCategory)) {
      res.status(400).json({ error: "vehicleCategory inválido" });
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: userId.trim() } });
    if (!user) {
      res.status(404).json({ error: "Usuario no encontrado" });
      return;
    }

    const rate = await prisma.vehicleRate.findUnique({ where: { id: vehicleRateId.trim() } });
    if (!rate) {
      res.status(404).json({ error: "Tarifa no encontrada" });
      return;
    }

    const contract = await prisma.fleetContract.create({
      data: {
        id: generateMixedId(),
        userId: user.id,
        vehiclePlate: vehiclePlate.trim().toUpperCase(),
        vehicleCategory: vehicleCategory as FleetVehicleCategory,
        vehicleRateId: rate.id,
        startedAt: startedAt ? new Date(startedAt) : new Date(),
        status: FleetContractStatus.ACTIVE,
        exemptWeeksTotal: exemptWeeksTotal != null ? Math.round(exemptWeeksTotal) : 4,
      },
      include: { vehicleRate: true },
    });
    res.status(201).json(contract);
  } catch (err) {
    next(err);
  }
});

adminWalletRouter.get("/contracts", async (_req, res, next) => {
  try {
    if (!assertEngine(res)) return;
    const rows = await prisma.fleetContract.findMany({
      include: {
        user: { select: { id: true, email: true } },
        vehicleRate: true,
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

adminWalletRouter.post("/sync-invoice-statuses", async (req, res, next) => {
  try {
    if (!assertEngine(res)) return;
    const userId = typeof req.body?.userId === "string" ? req.body.userId.trim() : undefined;
    const updated = await refreshWalletInvoiceStatuses(userId || undefined);
    res.json({ updated });
  } catch (err) {
    next(err);
  }
});

const WALLET_PAYMENT_METHODS = new Set([
  "transferencia",
  "efectivo",
  "pse",
  "nequi",
  "daviplata",
  "consignacion",
  "wompi",
  "otro",
]);

adminWalletRouter.get("/payments", async (req, res, next) => {
  try {
    if (!assertEngine(res)) return;
    const userId = typeof req.query.userId === "string" ? req.query.userId.trim() : undefined;
    const rows = await listWalletPayments({ userId, take: 100 });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

/** Registro manual Cartera (FIFO automático). */
adminWalletRouter.post("/payments", async (req, res, next) => {
  try {
    if (!assertEngine(res)) return;

    const {
      userId,
      amountCop,
      paidAt,
      paymentMethod,
      paymentReference,
      notes,
      payerName,
    } = req.body as {
      userId?: string;
      amountCop?: number | string;
      paidAt?: string;
      paymentMethod?: string;
      paymentReference?: string;
      notes?: string;
      payerName?: string;
    };

    if (!userId?.trim()) {
      res.status(400).json({ error: "Requiere userId" });
      return;
    }

    const amount = typeof amountCop === "number" ? amountCop : Number(amountCop);
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: "amountCop inválido" });
      return;
    }

    const method = paymentMethod?.trim().toLowerCase() ?? "transferencia";
    if (!WALLET_PAYMENT_METHODS.has(method)) {
      res.status(400).json({ error: "paymentMethod no válido" });
      return;
    }

    let paidAtDate: Date | undefined;
    if (paidAt) {
      paidAtDate = new Date(paidAt);
      if (Number.isNaN(paidAtDate.getTime())) {
        res.status(400).json({ error: "paidAt inválida" });
        return;
      }
    }

    const mergedNotes = [notes?.trim(), payerName?.trim() ? `Titular: ${payerName.trim()}` : null]
      .filter(Boolean)
      .join(" · ");

    const result = await registerWalletPayment({
      userId: userId.trim(),
      amountCop: amount,
      paidAt: paidAtDate,
      source: WalletPaymentSource.MANUAL,
      paymentMethod: method,
      paymentReference: paymentReference?.trim() || null,
      registeredByUserId: req.auth!.id,
      notes: mergedNotes || null,
      mirrorClientPayment: true,
    });

    res.status(201).json(result);
  } catch (err) {
    const statusCode =
      err && typeof err === "object" && "statusCode" in err && typeof (err as { statusCode: number }).statusCode === "number"
        ? (err as { statusCode: number }).statusCode
        : 500;
    const message = err instanceof Error ? err.message : "No se pudo registrar el pago";
    if (statusCode < 500) {
      res.status(statusCode).json({ error: message });
      return;
    }
    next(err);
  }
});