import {
  getMaintenancePlan,
  resolveMaintenancePlanIdFromVehicleLabel,
  type MaintenanceComponentSpec,
  type MaintenanceIntervalSpec,
  type MaintenanceVisitSpec,
  type VehicleMaintenancePlanId,
} from "../data/vehicleMaintenancePlans.js";

export type MaintenanceVisitStatus = "completed" | "due" | "upcoming" | "unknown";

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
  visits: MaintenanceVisitRow[];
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

export function formatComponentIntervalLabel(
  component: MaintenanceComponentSpec,
  planId: VehicleMaintenancePlanId,
): string {
  if (component.eachInspection) return "En cada revisión de taller";
  if (component.changeIntervalUnknown && !component.nammi?.km && !component.sky?.km) {
    return "Revisar en cada visita";
  }
  const spec = intervalForComponent(component, planId);
  if (!spec) return "Revisar en cada visita";
  const parts: string[] = [];
  if (spec.km != null && spec.km > 0) parts.push(`${spec.km.toLocaleString("es-CO")} km`);
  if (spec.monthsAfterDelivery != null && spec.monthsAfterDelivery > 0) {
    parts.push(`${spec.monthsAfterDelivery} meses`);
  }
  if (spec.repeatKm != null && spec.repeatKm > 0) {
    parts.push(`luego cada ${spec.repeatKm.toLocaleString("es-CO")} km`);
  }
  if (spec.repeatMonths != null && spec.repeatMonths > 0) {
    parts.push(`luego cada ${spec.repeatMonths} meses`);
  }
  if (!parts.length) {
    if (component.changeIntervalUnknown) return "Revisar en cada visita";
    return "Sin intervalo publicado";
  }
  return `Cada ${parts.join(" o ")} (lo que ocurra primero)`;
}

function visitDueDate(deliveredAt: Date, visit: MaintenanceVisitSpec): Date | null {
  if (visit.monthsAfterDelivery == null) return null;
  return addMonths(deliveredAt, visit.monthsAfterDelivery);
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
  const dueDate = visitDueDate(deliveredAt, visit);
  const kmDue = odometerKm != null && odometerKm >= visit.km;
  const dateDue = dueDate != null && now >= dueDate;
  if (kmDue || dateDue) return "due";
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
        kmRemaining: kmRemaining != null ? Math.max(0, kmRemaining) : null,
        daysRemaining: daysRemaining != null ? Math.max(0, daysRemaining) : null,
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
    visits,
    components,
    recentEvents: input.events.slice(0, 12).map((e) => ({
      planItemKey: e.planItemKey,
      performedAtIso: e.performedAt.toISOString(),
      odometerKm: e.odometerKm,
      notes: e.notes,
    })),
  };
}