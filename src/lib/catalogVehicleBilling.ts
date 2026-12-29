import type { FleetVehicleCategory } from "@prisma/client";
import { prisma } from "./prisma.js";

/**
 * Plazo para clientes nuevos (Fernando dic-2025): 260 semanas.
 * Landing (steps.items[3].description): «Después de 60 meses de pagos semanales puntuales…»
 * → 60 meses × (52/12) semanas/mes ≈ 260.
 */
export const LANDING_WEEKLY_PLAN_WEEKS = 260;

const SLUG_BY_KEYWORD: Array<{ pattern: RegExp; catalogId: string; category: FleetVehicleCategory }> = [
  { pattern: /nammi/i, catalogId: "NAMMI01", category: "NAMMI" },
  { pattern: /sky\s*ev|aeolus|skyev01/i, catalogId: "SKYEV01", category: "CAMIONETA" },
];

export function matchCatalogVehicleIdFromLabel(vehicleLabel: string): string | null {
  const text = vehicleLabel.trim();
  if (!text) return null;
  return SLUG_BY_KEYWORD.find((row) => row.pattern.test(text))?.catalogId ?? null;
}

export function shouldApplyPlanBillingPatch(existing: {
  installmentAmountCop: number | null;
  installmentCount: number | null;
} | null): boolean {
  return (
    existing?.installmentAmountCop == null &&
    existing?.installmentCount == null
  );
}

export async function resolveCatalogVehicleForDeliveryLabel(vehicleLabel: string) {
  const catalogId = matchCatalogVehicleIdFromLabel(vehicleLabel);
  if (!catalogId) return null;
  return prisma.catalogVehicle.findUnique({
    where: { id: catalogId },
    select: {
      id: true,
      name: true,
      weeklyPriceCop: true,
      type: true,
    },
  });
}

export function fleetCategoryForCatalogType(type: string): FleetVehicleCategory {
  return type.toUpperCase() === "CAMIONETA" ? "CAMIONETA" : "NAMMI";
}