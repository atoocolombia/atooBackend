import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LANDING_WEEKLY_PLAN_WEEKS,
  fleetCategoryForCatalogType,
  matchCatalogVehicleIdFromLabel,
  shouldApplyPlanBillingPatch,
} from "./catalogVehicleBilling.js";

describe("catalogVehicleBilling", () => {
  it("LANDING_WEEKLY_PLAN_WEEKS is 260 (60 meses × 52/12)", () => {
    assert.equal(LANDING_WEEKLY_PLAN_WEEKS, 260);
    assert.equal(Math.round((60 * 52) / 12), 260);
  });

  it("matchCatalogVehicleIdFromLabel detects Nammi and Sky", () => {
    assert.equal(matchCatalogVehicleIdFromLabel("Dongfeng Nammi"), "NAMMI01");
    assert.equal(matchCatalogVehicleIdFromLabel("AEOLUS Sky EV 01"), "SKYEV01");
    assert.equal(matchCatalogVehicleIdFromLabel("otro vehículo"), null);
  });

  it("shouldApplyPlanBillingPatch only when no prior installment fields", () => {
    assert.equal(shouldApplyPlanBillingPatch(null), true);
    assert.equal(
      shouldApplyPlanBillingPatch({ installmentAmountCop: null, installmentCount: null }),
      true,
    );
    assert.equal(
      shouldApplyPlanBillingPatch({ installmentAmountCop: 50_000, installmentCount: 26 }),
      false,
    );
  });

  it("fleetCategoryForCatalogType maps CAMIONETA", () => {
    assert.equal(fleetCategoryForCatalogType("CAMIONETA"), "CAMIONETA");
    assert.equal(fleetCategoryForCatalogType("carro"), "NAMMI");
  });
});