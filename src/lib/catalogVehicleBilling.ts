import type { FleetVehicleCategory } from "@prisma/client";
import { prisma } from "./prisma.js";

/** Plazo comercial en la landing: “60 meses de pagos semanales” (~260 semanas). */
export const LANDING_WEEKLY_PLAN_WEEKS = 260;

const SLUG_BY_KEYWORD: Array<{ pattern: RegExp; catalogId: string; category: FleetVehicleCategory }> = [
  { pattern: /nammi/i, catalogId: "NAMMI01", category: "NAMMI" },
  { pattern: /sky\s*ev|aeolus|skyev01/i, catalogId: "SKYEV01", category: "CAMIONETA" },
];

export async function resolveCatalogVehicleForDeliveryLabel(vehicleLabel: string) {
  const text = vehicleLabel.trim();
  if (!text) return null;
  const hit = SLUG_BY_KEYWORD.find((row) => row.pattern.test(text));
  if (!hit) return null;
  return prisma.catalogVehicle.findUnique({
    where: { id: hit.catalogId },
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