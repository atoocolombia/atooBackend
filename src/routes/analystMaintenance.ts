import { Router } from "express";
import {
  listAnalystFleetOdometer,
  listOdometerHistory,
  loadClientMaintenanceDashboard,
  registerAnalystMaintenanceEvent,
  registerAnalystOdometerBatch,
} from "../lib/vehicleMaintenanceService.js";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

export const analystMaintenanceRouter = Router();

analystMaintenanceRouter.use(requireAuth, requireRole("ANALYST", "ADMIN"));

analystMaintenanceRouter.get("/fleet-odometer", async (_req, res, next) => {
  try {
    const fleet = await listAnalystFleetOdometer();
    res.json(fleet);
  } catch (err) {
    next(err);
  }
});

analystMaintenanceRouter.get("/odometer/history/:userId", async (req, res, next) => {
  try {
    const userId = req.params.userId.trim();
    const history = await listOdometerHistory(userId);
    res.json({ history });
  } catch (err) {
    next(err);
  }
});

analystMaintenanceRouter.post("/odometer/batch", async (req, res, next) => {
  try {
    const body = req.body as {
      readings?: Array<{
        userId?: string;
        odometerKm?: number;
        recordedAt?: string;
        correctsReadingId?: string | null;
        voidReason?: string | null;
      }>;
    };
    const rows = body.readings ?? [];
    if (!rows.length) {
      res.status(400).json({ error: "Envía al menos una lectura." });
      return;
    }
    const results = await registerAnalystOdometerBatch({
      registeredByUserId: req.auth!.id,
      rows: rows.map((r) => ({
        userId: r.userId ?? "",
        odometerKm: Number(r.odometerKm),
        recordedAt: r.recordedAt,
        correctsReadingId: r.correctsReadingId,
        voidReason: r.voidReason,
      })),
    });
    const okCount = results.filter((r) => r.ok).length;
    res.status(okCount ? 200 : 422).json({ results, okCount, total: results.length });
  } catch (err) {
    next(err);
  }
});

analystMaintenanceRouter.get("/client/:userId", async (req, res, next) => {
  try {
    const userId = req.params.userId.trim();
    if (!userId) {
      res.status(400).json({ error: "userId requerido." });
      return;
    }
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, userType: true },
    });
    if (!user || user.userType !== "USER") {
      res.status(404).json({ error: "Cliente no encontrado." });
      return;
    }
    const maintenance = await loadClientMaintenanceDashboard(userId);
    res.json({ client: user, maintenance });
  } catch (err) {
    next(err);
  }
});

analystMaintenanceRouter.post("/record", async (req, res, next) => {
  try {
    const body = req.body as {
      userId?: string;
      planItemKey?: string;
      performedAt?: string;
      odometerKm?: number | null;
      notes?: string | null;
    };
    const clientUserId = body.userId?.trim();
    const planItemKey = body.planItemKey?.trim();
    if (!clientUserId || !planItemKey) {
      res.status(400).json({ error: "userId y planItemKey son obligatorios." });
      return;
    }
    const performedAt = body.performedAt?.trim() ? new Date(body.performedAt) : new Date();
    if (Number.isNaN(performedAt.getTime())) {
      res.status(400).json({ error: "Fecha inválida." });
      return;
    }
    const client = await prisma.user.findUnique({
      where: { id: clientUserId },
      select: { userType: true },
    });
    if (!client || client.userType !== "USER") {
      res.status(404).json({ error: "Cliente no encontrado." });
      return;
    }

    await registerAnalystMaintenanceEvent({
      clientUserId,
      registeredByUserId: req.auth!.id,
      planItemKey,
      performedAt,
      odometerKm: body.odometerKm,
      notes: body.notes,
    });
    const maintenance = await loadClientMaintenanceDashboard(clientUserId);
    res.status(201).json({ maintenance });
  } catch (err) {
    next(err);
  }
});