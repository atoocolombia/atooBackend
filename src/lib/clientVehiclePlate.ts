/** Intenta extraer placa colombiana de texto libre (declaración de entrega, etc.). */
export function extractPlateFromFreeText(text: string | null | undefined): string | null {
  if (!text?.trim()) return null;
  const normalized = text.toUpperCase().replace(/\s+/g, " ");
  const match = normalized.match(/\b([A-Z]{3})[\s-]*(\d{2,3})([A-Z])?\b/);
  if (!match) return null;
  return `${match[1]}${match[2]}${match[3] ?? ""}`;
}

export function resolveClientVehiclePlate(input: {
  gpsPlate: string | null | undefined;
  deliveryPlatesDecl: string | null | undefined;
}): string | null {
  const fromGps = input.gpsPlate?.trim();
  if (fromGps) return fromGps.toUpperCase();
  return extractPlateFromFreeText(input.deliveryPlatesDecl);
}