import {
  getMaintenancePlan,
  resolveMaintenancePlanIdFromVehicleLabel,
  type MaintenanceComponentSpec,
  type MaintenanceIntervalSpec,
  type MaintenanceVisitSpec,
  type VehicleMaintenancePlanId,
} from "../data/vehicleMaintenancePlans.js";

export type MaintenanceVisitStatus = "completed" | "due" | "upcoming" | "later" | "unknown";

export type MaintenanceCompletedRow = {
  visitId: string;
  title: string;
  summary: string;
  performedAtIso: string;
  odometerKm: number | null;
  notes: string | null;
};

export type MaintenanceRemainingRow = {
  id: string;
  title: string;
  summary: string;
  targetKm: number;
  targetDateIso: string | null;
};

export type MaintenanceVisitRow = {
  id: string;
  title: string;
  summary: string;
  targetKm: number;
  targetDateIso: string | null;
  status: MaintenanceVisitStatus;
  completedAtIso: string | null;
};

export type MaintenanceComponentRow = {
  id: string;
  title: string;
  action: string;
  intervalLabel: string;
  intensiveNote: string | null;
};

export type MaintenanceNextDue = {
  title: string;
  action: string;
  dueByKm: number | null;
  dueByDateIso: string | null;
  trigger: "km" | "date" | "either" | "unknown";
  kmRemaining: number | null;
  daysRemaining: number | null;
  overdue: boolean;
  visitId: string | null;
};

export type ClientMaintenanceDashboard = {
  planId: VehicleMaintenancePlanId | null;
  vehicleName: string | null;
  deliveredAtIso: string | null;
  disclaimer: string;
  needsDeliveryDate: boolean;
  needsOdometer: boolean;
  latestOdometerKm: number | null;
  latestOdometerRecordedAtIso: string | null;
  next: MaintenanceNextDue | null;
  /** @deprecated Usar completedVisits y remainingVisits */
  visits: MaintenanceVisitRow[];
  completedVisits: MaintenanceCompletedRow[];
  remainingVisits: MaintenanceRemainingRow[];
  components: MaintenanceComponentRow[];
  recentEvents: Array<{
    planItemKey: string;
    performedAtIso: string;
    odometerKm: number | null;
    notes: string | null;
  }>;
};

function addMonths(base: Date, months: number): Date {
  const d = new Date(base.getTime());
  d.setMonth(d.getMonth() + months);
  return d;
}

function daysBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

function intervalForComponent(
  component: MaintenanceComponentSpec,
  planId: VehicleMaintenancePlanId,
): MaintenanceIntervalSpec | undefined {
  return planId === "SKYEV01" ? component.sky : component.nammi;
}

function formatIntervalSpec(spec: MaintenanceIntervalSpec): string {
  const first: string[] = [];
  if (spec.km != null && spec.km > 0) first.push(`${spec.km.toLocaleString("es-CO")} km`);
  if (spec.monthsAfterDelivery != null && spec.monthsAfterDelivery > 0) {
    first.push(`${spec.monthsAfterDelivery} meses`);
  }
  const repeatParts: string[] = [];
  if (spec.repeatKm != null && spec.repeatKm > 0) {
    repeatParts.push(`${spec.repeatKm.toLocaleString("es-CO")} km`);
  }
  if (spec.repeatMonths != null && spec.repeatMonths > 0) {
    repeatParts.push(`${spec.repeatMonths} meses`);
  }

  if (first.length && repeatParts.length) {
    return `Primera vez a los ${first.join(" o ")}; luego cada ${repeatParts.join(" o ")} (lo que ocurra primero)`;
  }
  if (first.length) {
    return `Cada ${first.join(" o ")} (lo que ocurra primero)`;
  }
  if (repeatParts.length) {
    return `Cada ${repeatParts.join(" o ")} (lo que ocurra primero)`;
  }
  return "";
}

export function formatComponentIntervalLabel(
  component: MaintenanceComponentSpec,
  planId: VehicleMaintenancePlanId,
): string {
  const spec = intervalForComponent(component, planId);
  const specText = spec ? formatIntervalSpec(spec) : "";

  if (component.eachInspection && !specText) {
    return "En cada revisión de taller";
  }
  if (specText) {
    if (component.eachInspection) {
      return `En cada revisión de taller; cambio programado: ${specText}`;
    }
    return specText;
  }
  if (component.changeIntervalUnknown || component.eachInspection) {
    return "Revisar en cada visita";
  }
  return "Sin intervalo publicado";
}

function visitDueDate(deliveredAt: Date, visit: MaintenanceVisitSpec): Date | null {
  if (visit.monthsAfterDelivery == null) return null;
  return addMonths(deliveredAt, visit.monthsAfterDelivery);
}

function visitIsOverdue(
  visit: MaintenanceVisitSpec,
  deliveredAt: Date | null,
  odometerKm: number | null,
  completedKeys: Set<string>,
  now: Date,
): boolean {
  if (completedKeys.has(visit.id)) return false;
  if (!deliveredAt) return false;
  const dueDate = visitDueDate(deliveredAt, visit);
  const kmDue = odometerKm != null && odometerKm >= visit.km;
  const dateDue = dueDate != null && now >= dueDate;
  return kmDue || dateDue;
}

function visitStatus(
  visit: MaintenanceVisitSpec,
  deliveredAt: Date | null,
  odometerKm: number | null,
  completedKeys: Set<string>,
  now: Date,
): MaintenanceVisitStatus {
  if (completedKeys.has(visit.id)) return "completed";
  if (!deliveredAt) return "unknown";
  if (visitIsOverdue(visit, deliveredAt, odometerKm, completedKeys, now)) return "due";
  return "upcoming";
}

function compareNextVisit(
  a: { overdue: boolean; kmRemaining: number | null; daysRemaining: number | null },
  b: { overdue: boolean; kmRemaining: number | null; daysRemaining: number | null },
  preferKm: boolean,
): number {
  if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
  if (preferKm) {
    const aKm = a.kmRemaining ?? Number.POSITIVE_INFINITY;
    const bKm = b.kmRemaining ?? Number.POSITIVE_INFINITY;
    if (aKm !== bKm) return aKm - bKm;
  }
  const aDays = a.daysRemaining ?? Number.POSITIVE_INFINITY;
  const bDays = b.daysRemaining ?? Number.POSITIVE_INFINITY;
  return aDays - bDays;
}

export function buildClientMaintenanceDashboard(input: {
  vehicleName: string | null;
  deliveredAt: Date | null;
  latestOdometerKm: number | null;
  latestOdometerRecordedAt: Date | null;
  completedItemKeys: Set<string>;
  events: Array<{
    planItemKey: string;
    performedAt: Date;
    odometerKm: number | null;
    notes: string | null;
  }>;
  now?: Date;
}): ClientMaintenanceDashboard {
  const now = input.now ?? new Date();
  const planId = input.vehicleName
    ? resolveMaintenancePlanIdFromVehicleLabel(input.vehicleName)
    : null;
  const needsDeliveryDate = !input.deliveredAt;
  const needsOdometer = input.latestOdometerKm == null;

  if (!planId) {
    return {
      planId: null,
      vehicleName: input.vehicleName,
      deliveredAtIso: input.deliveredAt?.toISOString() ?? null,
      disclaimer:
        "Registra tu vehículo y la fecha de entrega para ver el plan de mantenimiento orientativo.",
      needsDeliveryDate,
      needsOdometer,
      latestOdometerKm: input.latestOdometerKm,
      latestOdometerRecordedAtIso: input.latestOdometerRecordedAt?.toISOString() ?? null,
      next: null,
      visits: [],
      completedVisits: [],
      remainingVisits: [],
      components: [],
      recentEvents: input.events.map((e) => ({
        planItemKey: e.planItemKey,
        performedAtIso: e.performedAt.toISOString(),
        odometerKm: e.odometerKm,
        notes: e.notes,
      })),
    };
  }

  const plan = getMaintenancePlan(planId);
  const deliveredAt = input.deliveredAt;

  const visits: MaintenanceVisitRow[] = plan.visits.map((visit) => {
    const status = visitStatus(
      visit,
      deliveredAt,
      input.latestOdometerKm,
      input.completedItemKeys,
      now,
    );
    const event = input.events.find((e) => e.planItemKey === visit.id);
    return {
      id: visit.id,
      title: visit.title,
      summary: visit.summary,
      targetKm: visit.km,
      targetDateIso: deliveredAt ? visitDueDate(deliveredAt, visit)?.toISOString() ?? null : null,
      status,
      completedAtIso: event?.performedAt.toISOString() ?? null,
    };
  });

  const components: MaintenanceComponentRow[] = plan.components.map((c) => ({
    id: c.id,
    title: c.title,
    action: c.action,
    intervalLabel: formatComponentIntervalLabel(c, planId),
    intensiveNote: c.intensiveNote ?? null,
  }));

  let next: MaintenanceNextDue | null = null;

  if (!needsDeliveryDate) {
    const candidates: MaintenanceNextDue[] = [];
    const preferKm = input.latestOdometerKm != null;

    for (const visit of plan.visits) {
      if (input.completedItemKeys.has(visit.id)) continue;
      const dueDate = visitDueDate(deliveredAt!, visit);
      const kmRemaining =
        input.latestOdometerKm != null ? visit.km - input.latestOdometerKm : null;
      const daysRemaining = dueDate ? daysBetween(now, dueDate) : null;
      const kmOver = kmRemaining != null && kmRemaining <= 0;
      const dateOver = daysRemaining != null && daysRemaining <= 0;

      let trigger: MaintenanceNextDue["trigger"] = "unknown";
      if (kmRemaining != null && daysRemaining != null) trigger = "either";
      else if (kmRemaining != null) trigger = "km";
      else if (daysRemaining != null) trigger = "date";

      candidates.push({
        title: visit.title,
        action: visit.summary,
        dueByKm: visit.km,
        dueByDateIso: dueDate?.toISOString() ?? null,
        trigger,
        kmRemaining,
        daysRemaining,
        overdue: kmOver || dateOver,
        visitId: visit.id,
      });
    }

    candidates.sort((a, b) =>
      compareNextVisit(
        {
          overdue: a.overdue,
          kmRemaining: a.kmRemaining,
          daysRemaining: a.daysRemaining,
        },
        {
          overdue: b.overdue,
          kmRemaining: b.kmRemaining,
          daysRemaining: b.daysRemaining,
        },
        preferKm,
      ),
    );
    if (candidates.length) next = candidates[0]!;
  }

  const eventByVisit = new Map<string, (typeof input.events)[number]>();
  for (const e of input.events) {
    if (!eventByVisit.has(e.planItemKey)) eventByVisit.set(e.planItemKey, e);
  }

  const completedVisits: MaintenanceCompletedRow[] = plan.visits
    .filter((v) => eventByVisit.has(v.id))
    .map((v) => {
      const ev = eventByVisit.get(v.id)!;
      return {
        visitId: v.id,
        title: v.title,
        summary: v.summary,
        performedAtIso: ev.performedAt.toISOString(),
        odometerKm: ev.odometerKm,
        notes: ev.notes,
      };
    })
    .sort((a, b) => b.performedAtIso.localeCompare(a.performedAtIso));

  const nextVisitId = next?.visitId ?? null;
  let seenNext = !nextVisitId;
  const remainingVisits: MaintenanceRemainingRow[] = [];
  for (const visit of plan.visits) {
    if (input.completedItemKeys.has(visit.id)) continue;
    if (!seenNext) {
      if (visit.id === nextVisitId) seenNext = true;
      continue;
    }
    if (
      visitIsOverdue(
        visit,
        deliveredAt,
        input.latestOdometerKm,
        input.completedItemKeys,
        now,
      )
    ) {
      continue;
    }
    remainingVisits.push({
      id: visit.id,
      title: visit.title,
      summary: visit.summary,
      targetKm: visit.km,
      targetDateIso: deliveredAt ? visitDueDate(deliveredAt, visit)?.toISOString() ?? null : null,
    });
  }

  const visitsWithLater: MaintenanceVisitRow[] = visits.map((row) => {
    if (row.status === "completed") return row;
    if (nextVisitId && row.id !== nextVisitId && row.status === "upcoming") {
      return { ...row, status: "later" as const };
    }
    return row;
  });

  return {
    planId,
    vehicleName: input.vehicleName,
    deliveredAtIso: deliveredAt?.toISOString() ?? null,
    disclaimer: plan.disclaimer,
    needsDeliveryDate,
    needsOdometer,
    latestOdometerKm: input.latestOdometerKm,
    latestOdometerRecordedAtIso: input.latestOdometerRecordedAt?.toISOString() ?? null,
    next,
    visits: visitsWithLater,
    completedVisits,
    remainingVisits,
    components,
    recentEvents: input.events.slice(0, 12).map((e) => ({
      planItemKey: e.planItemKey,
      performedAtIso: e.performedAt.toISOString(),
      odometerKm: e.odometerKm,
      notes: e.notes,
    })),
  };
}