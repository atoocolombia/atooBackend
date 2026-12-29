import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildClientMaintenanceDashboard,
  formatComponentIntervalLabel,
} from "./vehicleMaintenanceSchedule.js";
import { getMaintenancePlan } from "../data/vehicleMaintenancePlans.js";
import { OdometerDecreaseError } from "./vehicleMaintenanceService.js";

function assertVisitPartition(dash: ReturnType<typeof buildClientMaintenanceDashboard>, planId: "NAMMI01" | "SKYEV01") {
  const plan = getMaintenancePlan(planId);
  const buckets = new Map<string, string>();
  for (const v of dash.completedVisits) {
    buckets.set(v.visitId, "completed");
  }
  for (const v of dash.overdueVisits) {
    assert.ok(!buckets.has(v.id), `duplicado ${v.id}`);
    buckets.set(v.id, "overdue");
  }
  if (dash.next?.visitId) {
    assert.ok(!buckets.has(dash.next.visitId), `duplicado ${dash.next.visitId}`);
    buckets.set(dash.next.visitId, "next");
    assert.equal(dash.next.overdue, false);
  }
  for (const v of dash.remainingVisits) {
    assert.ok(!buckets.has(v.id), `duplicado ${v.id}`);
    buckets.set(v.id, "remaining");
  }
  for (const visit of plan.visits) {
    assert.ok(buckets.has(visit.id), `visita sin grupo: ${visit.id}`);
  }
  assert.equal(buckets.size, plan.visits.length);
}

function brakeLabel(planId: "NAMMI01" | "SKYEV01") {
  const plan = getMaintenancePlan(planId);
  const row = plan.components.find((c) => c.id === "liquido-frenos")!;
  return formatComponentIntervalLabel(row, planId);
}

describe("vehicleMaintenanceSchedule", () => {
  it("Nammi y Sky usan intervalos distintos en líquido de frenos", () => {
    const nammi = brakeLabel("NAMMI01");
    const sky = brakeLabel("SKYEV01");
    assert.match(nammi, /40\.000 km/);
    assert.match(nammi, /48 meses/);
    assert.doesNotMatch(nammi, /35\.000/);
    assert.match(sky, /35\.000 km/);
    assert.match(sky, /21 meses/);
    assert.match(sky, /luego cada 40\.000 km/);
    assert.match(sky, /24 meses/);
  });

  it("primera revisión ≠ revisión periódica", () => {
    const plan = getMaintenancePlan("NAMMI01");
    const first = formatComponentIntervalLabel(
      plan.components.find((c) => c.id === "primera-revision")!,
      "NAMMI01",
    );
    const periodic = formatComponentIntervalLabel(
      plan.components.find((c) => c.id === "revision-periodica")!,
      "NAMMI01",
    );
    assert.match(first, /5\.000 km/);
    assert.match(periodic, /10\.000 km/);
    assert.match(periodic, /12 meses/);
  });

  it("expone todas las visitas y componentes del plan", () => {
    const nammi = buildClientMaintenanceDashboard({
      vehicleName: "Dongfeng Nammi",
      deliveredAt: new Date("2025-01-01T12:00:00.000Z"),
      latestOdometerKm: 1000,
      latestOdometerRecordedAt: new Date("2025-02-01T12:00:00.000Z"),
      completedItemKeys: new Set(),
      events: [],
    });
    assert.equal(nammi.visits.length, getMaintenancePlan("NAMMI01").visits.length);
    assert.equal(nammi.components.length, getMaintenancePlan("NAMMI01").components.length);
    assert.equal(nammi.visits.length, 13);
    assert.equal(nammi.components.length, 16);

    const sky = buildClientMaintenanceDashboard({
      vehicleName: "Sky EV01",
      deliveredAt: new Date("2025-01-01T12:00:00.000Z"),
      latestOdometerKm: 1000,
      latestOdometerRecordedAt: null,
      completedItemKeys: new Set(),
      events: [],
    });
    assert.equal(sky.visits.length, 12);
  });

  it("elige próximo hito por km cuando hay odómetro", () => {
    const dash = buildClientMaintenanceDashboard({
      vehicleName: "Dongfeng Nammi",
      deliveredAt: new Date("2025-06-01T12:00:00.000Z"),
      latestOdometerKm: 4200,
      latestOdometerRecordedAt: new Date("2025-07-01T12:00:00.000Z"),
      completedItemKeys: new Set(),
      events: [],
      now: new Date("2025-07-01T12:00:00.000Z"),
    });
    assert.equal(dash.next?.visitId, "nammi-v-5000");
  });

  it("con 1 vencida: va a Vencidos y Se acerca es la siguiente al día", () => {
    const dash = buildClientMaintenanceDashboard({
      vehicleName: "Dongfeng Nammi",
      deliveredAt: new Date("2025-01-01T12:00:00.000Z"),
      latestOdometerKm: 5200,
      latestOdometerRecordedAt: new Date("2025-08-01T12:00:00.000Z"),
      completedItemKeys: new Set(),
      events: [],
      now: new Date("2025-08-01T12:00:00.000Z"),
    });
    assert.deepEqual(dash.overdueVisits.map((v) => v.id), ["nammi-v-5000"]);
    assert.equal(dash.next?.visitId, "nammi-v-10000");
    assert.equal(dash.next?.overdue, false);
    assertVisitPartition(dash, "NAMMI01");
  });

  it("sin odómetro: fechas coherentes para Sky", () => {
    const deliveredAt = new Date("2026-06-01T12:00:00.000Z");
    const now = new Date("2026-09-01T12:00:00.000Z");
    const dash = buildClientMaintenanceDashboard({
      vehicleName: "Dongfeng Aeolus Sky EV 01",
      deliveredAt,
      latestOdometerKm: null,
      latestOdometerRecordedAt: null,
      completedItemKeys: new Set(),
      events: [],
      now,
    });
    assert.equal(dash.needsOdometer, true);
    assert.deepEqual(dash.overdueVisits.map((v) => v.id), ["sky-v-5000"]);
    assert.equal(dash.next?.visitId, "sky-v-15000");
    assert.ok((dash.next?.daysRemaining ?? 0) > 0);
    assertVisitPartition(dash, "SKYEV01");
  });

  it("con varias vencidas: todas en Vencidos y Se acerca es la primera futura", () => {
    const dash = buildClientMaintenanceDashboard({
      vehicleName: "Dongfeng Nammi",
      deliveredAt: new Date("2025-06-01T12:00:00.000Z"),
      latestOdometerKm: 12000,
      latestOdometerRecordedAt: new Date("2026-01-01T12:00:00.000Z"),
      completedItemKeys: new Set(),
      events: [],
      now: new Date("2026-01-15T12:00:00.000Z"),
    });
    assert.deepEqual(dash.overdueVisits.map((v) => v.id), ["nammi-v-5000", "nammi-v-10000"]);
    assert.equal(dash.next?.visitId, "nammi-v-20000");
    assert.ok(dash.remainingVisits.every((v) => v.targetKm > 12000));
    assertVisitPartition(dash, "NAMMI01");
  });

  it("sin vencidas: Vencidos vacío y cada visita en un solo grupo", () => {
    const dash = buildClientMaintenanceDashboard({
      vehicleName: "Dongfeng Nammi",
      deliveredAt: new Date("2025-06-01T12:00:00.000Z"),
      latestOdometerKm: 4200,
      latestOdometerRecordedAt: new Date("2026-01-01T12:00:00.000Z"),
      completedItemKeys: new Set(),
      events: [],
      now: new Date("2026-01-15T12:00:00.000Z"),
    });
    assert.equal(dash.overdueVisits.length, 0);
    assert.equal(dash.next?.visitId, "nammi-v-5000");
    assertVisitPartition(dash, "NAMMI01");
  });

  it("agrupa hechos y pendientes posteriores al próximo", () => {
    const dash = buildClientMaintenanceDashboard({
      vehicleName: "Dongfeng Nammi",
      deliveredAt: new Date("2025-06-01T12:00:00.000Z"),
      latestOdometerKm: 12000,
      latestOdometerRecordedAt: new Date("2026-01-01T12:00:00.000Z"),
      completedItemKeys: new Set(["nammi-v-5000"]),
      events: [
        {
          planItemKey: "nammi-v-5000",
          performedAt: new Date("2025-09-01T12:00:00.000Z"),
          odometerKm: 5100,
          notes: "Primera revisión en taller",
        },
      ],
      now: new Date("2026-01-15T12:00:00.000Z"),
    });
    assert.equal(dash.completedVisits.length, 1);
    assert.equal(dash.completedVisits[0]?.visitId, "nammi-v-5000");
    assert.ok(dash.next?.visitId);
    assert.ok(dash.remainingVisits.every((v) => v.id !== dash.next?.visitId));
    assert.ok(dash.remainingVisits.length > 0);
  });

  it("software sin intervalo muestra solo revisión", () => {
    const label = formatComponentIntervalLabel(
      getMaintenancePlan("NAMMI01").components.find((c) => c.id === "software")!,
      "NAMMI01",
    );
    assert.match(label, /cada visita/i);
  });
});

describe("OdometerDecreaseError", () => {
  it("expone km anterior e intento", () => {
    const err = new OdometerDecreaseError(8000, 7000);
    assert.equal(err.previousKm, 8000);
    assert.equal(err.attemptedKm, 7000);
    assert.equal(err.name, "OdometerDecreaseError");
  });
});