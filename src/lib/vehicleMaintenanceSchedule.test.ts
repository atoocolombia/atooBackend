import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildClientMaintenanceDashboard,
  formatComponentIntervalLabel,
} from "./vehicleMaintenanceSchedule.js";
import { getMaintenancePlan } from "../data/vehicleMaintenancePlans.js";

describe("vehicleMaintenanceSchedule", () => {
  it("detects Nammi primera revisión como próximo hito", () => {
    const deliveredAt = new Date("2025-06-01T12:00:00.000Z");
    const now = new Date("2025-07-01T12:00:00.000Z");
    const dash = buildClientMaintenanceDashboard({
      vehicleName: "Dongfeng Nammi",
      deliveredAt,
      latestOdometerKm: 4200,
      latestOdometerRecordedAt: now,
      completedItemKeys: new Set(),
      events: [],
      now,
    });
    assert.equal(dash.planId, "NAMMI01");
    assert.equal(dash.next?.visitId, "nammi-v-5000");
    assert.equal(dash.next?.dueByKm, 5000);
    assert.equal(dash.needsOdometer, false);
  });

  it("marca visita vencida por km", () => {
    const deliveredAt = new Date("2025-01-01T12:00:00.000Z");
    const dash = buildClientMaintenanceDashboard({
      vehicleName: "Dongfeng Nammi",
      deliveredAt,
      latestOdometerKm: 5200,
      latestOdometerRecordedAt: new Date("2025-08-01T12:00:00.000Z"),
      completedItemKeys: new Set(),
      events: [],
      now: new Date("2025-08-01T12:00:00.000Z"),
    });
    const first = dash.visits.find((v) => v.id === "nammi-v-5000");
    assert.equal(first?.status, "due");
    assert.equal(dash.next?.overdue, true);
  });

  it("software sin intervalo muestra solo revisión", () => {
    const label = formatComponentIntervalLabel(
      getMaintenancePlan("NAMMI01").components.find((c) => c.id === "software")!,
      "NAMMI01",
    );
    assert.match(label, /cada visita/i);
  });

  it("pide datos sin entrega ni odómetro", () => {
    const dash = buildClientMaintenanceDashboard({
      vehicleName: "Dongfeng Aeolus Sky EV 01",
      deliveredAt: null,
      latestOdometerKm: null,
      latestOdometerRecordedAt: null,
      completedItemKeys: new Set(),
      events: [],
    });
    assert.equal(dash.needsDeliveryDate, true);
    assert.equal(dash.needsOdometer, true);
    assert.equal(dash.next, null);
    assert.ok(dash.visits.length > 0);
  });
});