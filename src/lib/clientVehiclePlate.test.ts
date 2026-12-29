import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extractPlateFromFreeText, resolveClientVehiclePlate } from "./clientVehiclePlate.js";

describe("clientVehiclePlate", () => {
  it("prioriza GPS y usa declaración de entrega como respaldo", () => {
    assert.equal(
      resolveClientVehiclePlate({
        gpsPlate: "abc123",
        deliveryPlatesDecl: "Placa XYZ999",
      }),
      "ABC123",
    );
    assert.equal(
      resolveClientVehiclePlate({
        gpsPlate: null,
        deliveryPlatesDecl: "Matrícula vehículo ABC123 cartagena",
      }),
      "ABC123",
    );
    assert.equal(resolveClientVehiclePlate({ gpsPlate: null, deliveryPlatesDecl: null }), null);
  });

  it("extrae patrón de placa en texto libre", () => {
    assert.equal(extractPlateFromFreeText("PLACA KLM45G CHASIS 9BW"), "KLM45G");
  });
});