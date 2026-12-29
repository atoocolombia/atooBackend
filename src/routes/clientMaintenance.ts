import { Router } from "express";
import { loadClientMaintenanceDashboard } from "../lib/vehicleMaintenanceService.js";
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

clientMaintenanceRouter.post("/odometer", (_req, res) => {
  res.status(403).json({
    error: "El kilometraje lo actualiza el equipo de atoo. Si necesitas un ajuste, contacta a soporte.",
  });
});