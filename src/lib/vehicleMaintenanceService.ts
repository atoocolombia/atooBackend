import { randomBytes } from "node:crypto";
import { VehicleOdometerSource } from "@prisma/client";
import { prisma } from "./prisma.js";
import { buildClientMaintenanceDashboard } from "./vehicleMaintenanceSchedule.js";

function newId(): string {
  return randomBytes(12).toString("hex");
}

export async function loadClientMaintenanceDashboard(userId: string) {
  const [plan, latestOdometer, events] = await Promise.all([
    prisma.clientVehiclePlan.findUnique({
      where: { userId },
      select: { vehicleName: true, deliveredAt: true },
    }),
    prisma.vehicleOdometerReading.findFirst({
      where: { userId },
      orderBy: { recordedAt: "desc" },
    }),
    prisma.vehicleMaintenanceEvent.findMany({
      where: { userId },
      orderBy: { performedAt: "desc" },
      take: 24,
    }),
  ]);

  const completedKeys = new Set(events.map((e) => e.planItemKey));

  return buildClientMaintenanceDashboard({
    vehicleName: plan?.vehicleName ?? null,
    deliveredAt: plan?.deliveredAt ?? null,
    latestOdometerKm: latestOdometer?.odometerKm ?? null,
    latestOdometerRecordedAt: latestOdometer?.recordedAt ?? null,
    completedItemKeys: completedKeys,
    events: events.map((e) => ({
      planItemKey: e.planItemKey,
      performedAt: e.performedAt,
      odometerKm: e.odometerKm,
      notes: e.notes,
    })),
  });
}

export class OdometerDecreaseError extends Error {
  constructor(
    readonly previousKm: number,
    readonly attemptedKm: number,
  ) {
    super("El kilometraje no puede ser menor al último registro.");
    this.name = "OdometerDecreaseError";
  }
}

export async function registerClientOdometerReading(input: {
  userId: string;
  odometerKm: number;
  recordedAt: Date;
  allowDecrease?: boolean;
}) {
  if (!Number.isFinite(input.odometerKm) || input.odometerKm < 0) {
    throw new Error("Kilometraje inválido.");
  }
  const km = Math.round(input.odometerKm);
  const last = await prisma.vehicleOdometerReading.findFirst({
    where: { userId: input.userId },
    orderBy: { recordedAt: "desc" },
  });
  if (last && km < last.odometerKm && !input.allowDecrease) {
    throw new OdometerDecreaseError(last.odometerKm, km);
  }
  const row = await prisma.vehicleOdometerReading.create({
    data: {
      id: newId(),
      userId: input.userId,
      odometerKm: km,
      recordedAt: input.recordedAt,
      source: VehicleOdometerSource.CLIENT,
    },
  });
  return row;
}

export async function registerAnalystMaintenanceEvent(input: {
  clientUserId: string;
  registeredByUserId: string;
  planItemKey: string;
  performedAt: Date;
  odometerKm?: number | null;
  notes?: string | null;
}) {
  const key = input.planItemKey.trim();
  if (!key) throw new Error("planItemKey requerido.");
  const odometerKm =
    input.odometerKm != null && Number.isFinite(input.odometerKm)
      ? Math.round(input.odometerKm)
      : null;

  const event = await prisma.vehicleMaintenanceEvent.create({
    data: {
      id: newId(),
      userId: input.clientUserId,
      planItemKey: key,
      performedAt: input.performedAt,
      odometerKm,
      notes: input.notes?.trim() || null,
      registeredByUserId: input.registeredByUserId,
    },
  });

  if (odometerKm != null && odometerKm >= 0) {
    await prisma.vehicleOdometerReading.create({
      data: {
        id: newId(),
        userId: input.clientUserId,
        odometerKm,
        recordedAt: input.performedAt,
        source: VehicleOdometerSource.ANALYST,
      },
    });
  }

  return event;
}