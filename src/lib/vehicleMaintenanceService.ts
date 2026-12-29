import { randomBytes } from "node:crypto";
import { VehicleOdometerSource } from "@prisma/client";
import { prisma } from "./prisma.js";
import { buildClientMaintenanceDashboard } from "./vehicleMaintenanceSchedule.js";
import { currentBogotaWeekRange, isInstantInBogotaWeek } from "./bogotaWeek.js";
import { resolveClientVehiclePlate } from "./clientVehiclePlate.js";
import { getMaintenancePlan, resolveMaintenancePlanIdFromVehicleLabel } from "../data/vehicleMaintenancePlans.js";

function newId(): string {
  return randomBytes(12).toString("hex");
}

const activeOdometerWhere = { voidedAt: null as Date | null };

export async function loadClientMaintenanceDashboard(userId: string) {
  const [plan, latestOdometer, events] = await Promise.all([
    prisma.clientVehiclePlan.findUnique({
      where: { userId },
      select: { vehicleName: true, deliveredAt: true },
    }),
    prisma.vehicleOdometerReading.findFirst({
      where: { userId, ...activeOdometerWhere },
      orderBy: { recordedAt: "desc" },
    }),
    prisma.vehicleMaintenanceEvent.findMany({
      where: { userId },
      orderBy: { performedAt: "desc" },
      take: 48,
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
    super("El kilometraje no puede ser menor al último registro vigente.");
    this.name = "OdometerDecreaseError";
  }
}

async function latestActiveOdometer(userId: string) {
  return prisma.vehicleOdometerReading.findFirst({
    where: { userId, voidedAt: null },
    orderBy: { recordedAt: "desc" },
  });
}

export async function registerAnalystOdometerReading(input: {
  clientUserId: string;
  registeredByUserId: string;
  odometerKm: number;
  recordedAt: Date;
  correctsReadingId?: string | null;
  voidReason?: string | null;
}) {
  if (!Number.isFinite(input.odometerKm) || input.odometerKm < 0) {
    throw new Error("Kilometraje inválido.");
  }
  const km = Math.round(input.odometerKm);

  const plan = await prisma.clientVehiclePlan.findUnique({
    where: { userId: input.clientUserId },
    select: { userId: true },
  });
  if (!plan) {
    throw new Error("El cliente no tiene vehículo entregado.");
  }

  return prisma.$transaction(async (tx) => {
    if (input.correctsReadingId) {
      const wrong = await tx.vehicleOdometerReading.findFirst({
        where: {
          id: input.correctsReadingId,
          userId: input.clientUserId,
          voidedAt: null,
        },
      });
      if (!wrong) {
        throw new Error("Lectura a corregir no encontrada o ya anulada.");
      }
      await tx.vehicleOdometerReading.update({
        where: { id: wrong.id },
        data: {
          voidedAt: new Date(),
          voidReason: input.voidReason?.trim() || "Corrección de lectura",
        },
      });
    }

    const last = await tx.vehicleOdometerReading.findFirst({
      where: { userId: input.clientUserId, voidedAt: null },
      orderBy: { recordedAt: "desc" },
    });
    if (last && km < last.odometerKm) {
      throw new OdometerDecreaseError(last.odometerKm, km);
    }

    return tx.vehicleOdometerReading.create({
      data: {
        id: newId(),
        userId: input.clientUserId,
        odometerKm: km,
        recordedAt: input.recordedAt,
        source: VehicleOdometerSource.ANALYST,
        registeredByUserId: input.registeredByUserId,
        correctsReadingId: input.correctsReadingId?.trim() || null,
      },
    });
  });
}

export type AnalystFleetOdometerRow = {
  userId: string;
  clientEmail: string;
  clientName: string;
  vehicleName: string;
  plate: string | null;
  vin: string | null;
  planId: string | null;
  latestOdometerKm: number | null;
  latestOdometerRecordedAtIso: string | null;
  latestReadingId: string | null;
  needsReadingThisWeek: boolean;
  visitOptions: Array<{ id: string; title: string }>;
};

export async function listAnalystFleetOdometer(): Promise<{
  weekLabel: string;
  rows: AnalystFleetOdometerRow[];
}> {
  const week = currentBogotaWeekRange();
  const plans = await prisma.clientVehiclePlan.findMany({
    include: {
      user: {
        select: {
          id: true,
          email: true,
          identityExtraction: { select: { firstName: true, lastName: true } },
        },
      },
    },
    orderBy: { vehicleName: "asc" },
  });

  const userIds = plans.map((p) => p.userId);
  const [readings, weekReadings, gpsPlates, deliveryRows, openEvents] = await Promise.all([
    prisma.vehicleOdometerReading.findMany({
      where: { userId: { in: userIds }, voidedAt: null },
      orderBy: { recordedAt: "desc" },
    }),
    prisma.vehicleOdometerReading.findMany({
      where: {
        userId: { in: userIds },
        voidedAt: null,
        recordedAt: { gte: week.start, lt: week.end },
      },
    }),
    prisma.clientGpsReport.findMany({
      where: { userId: { in: userIds } },
      orderBy: { createdAt: "desc" },
      select: { userId: true, plate: true },
    }),
    prisma.vehicleDelivery.findMany({
      where: { userId: { in: userIds } },
      orderBy: { updatedAt: "desc" },
      select: { userId: true, platesChassisDecl: true },
    }),
    prisma.vehicleMaintenanceEvent.findMany({
      where: { userId: { in: userIds } },
      select: { userId: true, planItemKey: true },
    }),
  ]);

  const latestByUser = new Map<string, (typeof readings)[0]>();
  for (const r of readings) {
    if (!latestByUser.has(r.userId)) latestByUser.set(r.userId, r);
  }
  const weekUsers = new Set(weekReadings.map((r) => r.userId));
  const gpsPlateByUser = new Map<string, string>();
  for (const g of gpsPlates) {
    if (g.plate && !gpsPlateByUser.has(g.userId)) gpsPlateByUser.set(g.userId, g.plate);
  }
  const deliveryDeclByUser = new Map<string, string>();
  for (const d of deliveryRows) {
    if (d.userId && d.platesChassisDecl && !deliveryDeclByUser.has(d.userId)) {
      deliveryDeclByUser.set(d.userId, d.platesChassisDecl);
    }
  }
  const completedByUser = new Map<string, Set<string>>();
  for (const ev of openEvents) {
    if (!completedByUser.has(ev.userId)) completedByUser.set(ev.userId, new Set());
    completedByUser.get(ev.userId)!.add(ev.planItemKey);
  }

  const rows: AnalystFleetOdometerRow[] = plans.map((p) => {
    const first = p.user.identityExtraction?.firstName?.trim() ?? "";
    const last = p.user.identityExtraction?.lastName?.trim() ?? "";
    const clientName = [first, last].filter(Boolean).join(" ") || p.user.email;
    const planId = resolveMaintenancePlanIdFromVehicleLabel(p.vehicleName);
    const visitOptions = planId
      ? getMaintenancePlan(planId).visits
          .filter((v) => !completedByUser.get(p.userId)?.has(v.id))
          .map((v) => ({ id: v.id, title: v.title }))
      : [];
    const latest = latestByUser.get(p.userId);
    return {
      userId: p.userId,
      clientEmail: p.user.email,
      clientName,
      vehicleName: p.vehicleName,
      plate: resolveClientVehiclePlate({
        gpsPlate: gpsPlateByUser.get(p.userId),
        deliveryPlatesDecl: deliveryDeclByUser.get(p.userId),
      }),
      vin: p.vin,
      planId,
      latestOdometerKm: latest?.odometerKm ?? null,
      latestOdometerRecordedAtIso: latest?.recordedAt.toISOString() ?? null,
      latestReadingId: latest?.id ?? null,
      needsReadingThisWeek: !weekUsers.has(p.userId),
      visitOptions,
    };
  });

  return { weekLabel: week.label, rows };
}

export type OdometerHistoryRow = {
  id: string;
  odometerKm: number;
  recordedAtIso: string;
  source: string;
  registeredByEmail: string | null;
  voidedAtIso: string | null;
  voidReason: string | null;
  correctsReadingId: string | null;
};

export async function listOdometerHistory(clientUserId: string): Promise<OdometerHistoryRow[]> {
  const rows = await prisma.vehicleOdometerReading.findMany({
    where: { userId: clientUserId },
    orderBy: { recordedAt: "desc" },
    take: 40,
    include: {
      registeredBy: { select: { email: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    odometerKm: r.odometerKm,
    recordedAtIso: r.recordedAt.toISOString(),
    source: r.source,
    registeredByEmail: r.registeredBy?.email ?? null,
    voidedAtIso: r.voidedAt?.toISOString() ?? null,
    voidReason: r.voidReason,
    correctsReadingId: r.correctsReadingId,
  }));
}

export type BatchOdometerResult = {
  userId: string;
  ok: boolean;
  error?: string;
  code?: string;
  previousKm?: number;
  readingId?: string;
};

export async function registerAnalystOdometerBatch(input: {
  registeredByUserId: string;
  rows: Array<{
    userId: string;
    odometerKm: number;
    recordedAt?: string;
    correctsReadingId?: string | null;
    voidReason?: string | null;
  }>;
}): Promise<BatchOdometerResult[]> {
  const results: BatchOdometerResult[] = [];
  for (const row of input.rows) {
    const userId = row.userId?.trim();
    if (!userId) {
      results.push({ userId: "", ok: false, error: "userId requerido" });
      continue;
    }
    const km = Number(row.odometerKm);
    if (!Number.isFinite(km)) {
      results.push({ userId, ok: false, error: "Kilometraje inválido" });
      continue;
    }
    try {
      const recordedAt = row.recordedAt?.trim()
        ? new Date(row.recordedAt)
        : new Date();
      if (Number.isNaN(recordedAt.getTime())) {
        results.push({ userId, ok: false, error: "Fecha inválida" });
        continue;
      }
      const reading = await registerAnalystOdometerReading({
        clientUserId: userId,
        registeredByUserId: input.registeredByUserId,
        odometerKm: km,
        recordedAt,
        correctsReadingId: row.correctsReadingId,
        voidReason: row.voidReason,
      });
      results.push({ userId, ok: true, readingId: reading.id });
    } catch (err) {
      if (err instanceof OdometerDecreaseError) {
        results.push({
          userId,
          ok: false,
          code: "ODOMETER_DECREASE",
          error: err.message,
          previousKm: err.previousKm,
        });
        continue;
      }
      results.push({
        userId,
        ok: false,
        error: err instanceof Error ? err.message : "Error al guardar",
      });
    }
  }
  return results;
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
    const last = await latestActiveOdometer(input.clientUserId);
    if (!last || odometerKm >= last.odometerKm) {
      await prisma.vehicleOdometerReading.create({
        data: {
          id: newId(),
          userId: input.clientUserId,
          odometerKm,
          recordedAt: input.performedAt,
          source: VehicleOdometerSource.ANALYST,
          registeredByUserId: input.registeredByUserId,
        },
      });
    }
  }

  return event;
}

/** @deprecated El cliente ya no registra odómetro. */
export async function registerClientOdometerReading() {
  throw new Error("El kilometraje lo registra el equipo de atoo.");
}

export { isInstantInBogotaWeek, currentBogotaWeekRange };