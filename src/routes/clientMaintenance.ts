import { Router } from "express";
import {
  loadClientMaintenanceDashboard,
  OdometerDecreaseError,
  registerClientOdometerReading,
} from "../lib/vehicleMaintenanceService.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

export const clientMaintenanceRouter = Router();

clientMaintenanceRouter.use(requireAuth, requireRole("USER", "ADMIN"));

clientMaintenanceRouter.get("/", async (req, res, next) => {
  try {
    const userId = req.auth!.id;
    const dashboard = await loadClientMaintenanceDashboard(userId);
    res.json({ maintenance: dashboard });
  } catch (err) {
    next(err);
  }
});

clientMaintenanceRouter.post("/odometer", async (req, res, next) => {
  try {
    const userId = req.auth!.id;
    const body = req.body as {
      odometerKm?: number;
      recordedAt?: string;
      confirmDecrease?: boolean;
    };
    const odometerKm = Number(body.odometerKm);
    const recordedAt = body.recordedAt?.trim() ? new Date(body.recordedAt) : new Date();
    if (Number.isNaN(recordedAt.getTime())) {
      res.status(400).json({ error: "Fecha inválida." });
      return;
    }

    try {
      const row = await registerClientOdometerReading({
        userId,
        odometerKm,
        recordedAt,
        allowDecrease: body.confirmDecrease === true,
      });
      const maintenance = await loadClientMaintenanceDashboard(userId);
      res.status(201).json({ reading: row, maintenance });
    } catch (err) {
      if (err instanceof OdometerDecreaseError) {
        res.status(409).json({
          error: err.message,
          code: "ODOMETER_DECREASE",
          previousKm: err.previousKm,
          attemptedKm: err.attemptedKm,
        });
        return;
      }
      throw err;
    }
  } catch (err) {
    next(err);
  }
});