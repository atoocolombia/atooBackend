/**
 * Plan de mantenimiento orientativo (Nammi / Sky). Editar aquí intervalos y visitas.
 * Fuente: docs/mantenimientos-vehiculos-electricos.md (dic-2025).
 */

export type VehicleMaintenancePlanId = "NAMMI01" | "SKYEV01";

export type MaintenanceIntervalSpec = {
  km?: number | null;
  monthsAfterDelivery?: number | null;
  repeatKm?: number | null;
  repeatMonths?: number | null;
};

export type MaintenanceVisitSpec = {
  id: string;
  km: number;
  monthsAfterDelivery?: number | null;
  title: string;
  summary: string;
};

export type MaintenanceComponentSpec = {
  id: string;
  title: string;
  action: string;
  eachInspection?: boolean;
  changeIntervalUnknown?: boolean;
  nammi?: MaintenanceIntervalSpec;
  sky?: MaintenanceIntervalSpec;
  intensiveNote?: string;
};

export type VehicleMaintenancePlanSpec = {
  id: VehicleMaintenancePlanId;
  displayName: string;
  visits: MaintenanceVisitSpec[];
  components: MaintenanceComponentSpec[];
  disclaimer: string;
};

const DISCLAIMER =
  "Esta es una guía basada en manuales del fabricante de otros mercados. El taller autorizado confirma qué toca en tu vehículo y cuándo agendar.";

const SHARED_COMPONENTS: MaintenanceComponentSpec[] = [
  {
    id: "primera-revision",
    title: "Primera revisión",
    action: "Revisión general.",
    nammi: { km: 5000, monthsAfterDelivery: null },
    sky: { km: 5000, monthsAfterDelivery: 3 },
  },
  {
    id: "revision-periodica",
    title: "Revisión periódica",
    action: "Revisar, ajustar y escanear el vehículo.",
    nammi: { km: 10000, monthsAfterDelivery: 12, repeatKm: 10000, repeatMonths: 12 },
    sky: { km: 10000, monthsAfterDelivery: 6, repeatKm: 10000, repeatMonths: 6 },
    intensiveNote: "Control intermedio cada 5.000 km o 3 meses si trabajas con el carro.",
  },
  {
    id: "rotacion-llantas",
    title: "Rotación de llantas",
    action: "Rotar llantas y ajustar presión.",
    nammi: { km: 10000, repeatKm: 10000 },
    sky: { km: 10000, repeatKm: 10000 },
  },
  {
    id: "alineacion-balanceo",
    title: "Alineación y balanceo",
    action: "Revisar y corregir alineación o balanceo según desgaste.",
    nammi: { km: 30000, repeatKm: 20000 },
    sky: { km: 15000, monthsAfterDelivery: 9, repeatKm: 20000, repeatMonths: 12 },
    intensiveNote: "Antes si notas desgaste disparejo.",
  },
  {
    id: "pastillas-discos",
    title: "Pastillas y discos de freno",
    action: "Medir desgaste; cambiar si llegan al límite.",
    eachInspection: true,
    intensiveNote: "Cada 5.000 km o 3 meses con uso intensivo.",
  },
  {
    id: "liquido-frenos",
    title: "Líquido de frenos",
    action: "Cambiar líquido de frenos.",
    nammi: { km: 40000, monthsAfterDelivery: 48 },
    sky: { km: 35000, monthsAfterDelivery: 21, repeatKm: 40000, repeatMonths: 24 },
    intensiveNote: "Cada 20.000 km o 12 meses con uso intensivo.",
  },
  {
    id: "refrigerante-motor",
    title: "Refrigerante del motor",
    action: "Cambiar refrigerante.",
    nammi: { km: 40000, monthsAfterDelivery: 48 },
    sky: { km: 35000, monthsAfterDelivery: 21, repeatKm: 30000, repeatMonths: 18 },
  },
  {
    id: "refrigerante-bateria",
    title: "Refrigerante de la batería",
    action: "Cambiar refrigerante de la batería.",
    changeIntervalUnknown: true,
    nammi: { km: null, monthsAfterDelivery: null },
    sky: { km: 35000, monthsAfterDelivery: 21, repeatKm: 30000, repeatMonths: 18 },
  },
  {
    id: "aceite-reductor",
    title: "Aceite del reductor",
    action: "Cambiar aceite del reductor.",
    nammi: { km: 60000, monthsAfterDelivery: 72 },
    sky: { km: 55000, monthsAfterDelivery: 33, repeatKm: 60000, repeatMonths: 36 },
  },
  {
    id: "filtro-cabina",
    title: "Filtro de cabina",
    action: "Cambiar filtro de cabina.",
    nammi: { km: 20000, monthsAfterDelivery: 24, repeatKm: 20000, repeatMonths: 24 },
    sky: { km: 15000, monthsAfterDelivery: 9, repeatKm: 20000, repeatMonths: 12 },
    intensiveNote: "Cada 10.000 km o 6 meses con mucho polvo.",
  },
  {
    id: "bateria-12v",
    title: "Batería de 12 V",
    action: "Revisar carga y bornes.",
    eachInspection: true,
    changeIntervalUnknown: true,
  },
  {
    id: "bateria-hv",
    title: "Batería de alto voltaje y puerto de carga",
    action: "Revisar y escanear; revisar puerto y tapa.",
    eachInspection: true,
    changeIntervalUnknown: true,
    sky: { km: 15000, monthsAfterDelivery: null },
  },
  {
    id: "suspension-direccion",
    title: "Suspensión y dirección",
    action: "Revisar y apretar según desgaste.",
    eachInspection: true,
    intensiveNote: "Cada 5.000 km o 3 meses con uso intensivo.",
  },
  {
    id: "aire-acondicionado",
    title: "Aire acondicionado",
    action: "Revisar líneas y fugas.",
    eachInspection: true,
    changeIntervalUnknown: true,
  },
  {
    id: "plumillas",
    title: "Plumillas",
    action: "Cambiar plumillas.",
    nammi: { km: null, monthsAfterDelivery: 6 },
    sky: { km: null, monthsAfterDelivery: 6, repeatMonths: 6 },
  },
  {
    id: "software",
    title: "Software del vehículo",
    action: "Pedir revisión de actualizaciones en cada visita.",
    changeIntervalUnknown: true,
  },
];

/** Calendario por kilometraje — Nammi (tabla §4 del documento). */
const NAMMI_VISITS: MaintenanceVisitSpec[] = [
  { id: "nammi-v-5000", km: 5000, title: "5.000 km", summary: "Primera revisión." },
  {
    id: "nammi-v-10000",
    km: 10000,
    monthsAfterDelivery: 12,
    title: "10.000 km o 12 meses",
    summary: "Revisión periódica. Revisar filtro de cabina; con polvo intenso, cambiarlo.",
  },
  {
    id: "nammi-v-20000",
    km: 20000,
    monthsAfterDelivery: 24,
    title: "20.000 km o 24 meses",
    summary: "Cambiar filtro de cabina. Uso intensivo: valorar líquido de frenos.",
  },
  { id: "nammi-v-30000", km: 30000, monthsAfterDelivery: 36, title: "30.000 km", summary: "Alineación." },
  {
    id: "nammi-v-40000",
    km: 40000,
    monthsAfterDelivery: 48,
    title: "40.000 km o 48 meses",
    summary: "Cambiar filtro de cabina, líquido de frenos y refrigerante del motor.",
  },
  { id: "nammi-v-50000", km: 50000, monthsAfterDelivery: 60, title: "50.000 km", summary: "Alineación." },
  {
    id: "nammi-v-60000",
    km: 60000,
    monthsAfterDelivery: 72,
    title: "60.000 km o 72 meses",
    summary: "Cambiar filtro de cabina y aceite del reductor. Uso intensivo: líquido de frenos.",
  },
  { id: "nammi-v-70000", km: 70000, monthsAfterDelivery: 84, title: "70.000 km", summary: "Alineación." },
  {
    id: "nammi-v-80000",
    km: 80000,
    monthsAfterDelivery: 96,
    title: "80.000 km o 96 meses",
    summary: "Cambiar filtro de cabina, líquido de frenos y refrigerante.",
  },
  { id: "nammi-v-90000", km: 90000, monthsAfterDelivery: 108, title: "90.000 km", summary: "Alineación." },
  {
    id: "nammi-v-100000",
    km: 100000,
    monthsAfterDelivery: 120,
    title: "100.000 km o 120 meses",
    summary: "Cambiar filtro de cabina. Uso intensivo: líquido de frenos.",
  },
  { id: "nammi-v-110000", km: 110000, monthsAfterDelivery: 132, title: "110.000 km", summary: "Alineación." },
  {
    id: "nammi-v-120000",
    km: 120000,
    monthsAfterDelivery: 144,
    title: "120.000 km o 144 meses",
    summary: "Cambiar filtro, refrigerante y aceite del reductor. Validar líquido de frenos con el taller.",
  },
];

/** Calendario Sky EV01 (tabla §4 del documento). */
const SKY_VISITS: MaintenanceVisitSpec[] = [
  { id: "sky-v-5000", km: 5000, monthsAfterDelivery: 3, title: "5.000 km o 3 meses", summary: "Primera revisión." },
  {
    id: "sky-v-15000",
    km: 15000,
    monthsAfterDelivery: 9,
    title: "15.000 km o 9 meses",
    summary: "Cambiar filtro de cabina y revisar balanceo.",
  },
  { id: "sky-v-25000", km: 25000, monthsAfterDelivery: 15, title: "25.000 km", summary: "Limpiar filtro de cabina." },
  {
    id: "sky-v-35000",
    km: 35000,
    monthsAfterDelivery: 21,
    title: "35.000 km o 21 meses",
    summary: "Cambiar filtro, líquido de frenos, refrigerantes y balanceo.",
  },
  { id: "sky-v-45000", km: 45000, monthsAfterDelivery: 27, title: "45.000 km", summary: "Limpiar filtro de cabina." },
  {
    id: "sky-v-55000",
    km: 55000,
    monthsAfterDelivery: 33,
    title: "55.000 km o 33 meses",
    summary: "Cambiar filtro, aceite del reductor y balanceo.",
  },
  {
    id: "sky-v-65000",
    km: 65000,
    monthsAfterDelivery: 39,
    title: "65.000 km o 39 meses",
    summary: "Cambiar refrigerante de motor y batería; limpiar filtro.",
  },
  {
    id: "sky-v-75000",
    km: 75000,
    monthsAfterDelivery: 45,
    title: "75.000 km o 45 meses",
    summary: "Cambiar filtro de cabina y líquido de frenos; balanceo.",
  },
  { id: "sky-v-85000", km: 85000, monthsAfterDelivery: 51, title: "85.000 km", summary: "Limpiar filtro de cabina." },
  {
    id: "sky-v-95000",
    km: 95000,
    monthsAfterDelivery: 57,
    title: "95.000 km o 57 meses",
    summary: "Cambiar filtro, refrigerantes y balanceo. Uso intensivo: valorar líquido de frenos.",
  },
  { id: "sky-v-105000", km: 105000, monthsAfterDelivery: 63, title: "105.000 km", summary: "Limpiar filtro de cabina." },
  {
    id: "sky-v-115000",
    km: 115000,
    monthsAfterDelivery: 69,
    title: "115.000 km o 69 meses",
    summary: "Cambiar filtro, líquido de frenos y aceite del reductor; balanceo.",
  },
];

export const VEHICLE_MAINTENANCE_PLANS: Record<VehicleMaintenancePlanId, VehicleMaintenancePlanSpec> = {
  NAMMI01: {
    id: "NAMMI01",
    displayName: "Dongfeng Nammi",
    disclaimer: DISCLAIMER,
    visits: NAMMI_VISITS,
    components: SHARED_COMPONENTS,
  },
  SKYEV01: {
    id: "SKYEV01",
    displayName: "Dongfeng Aeolus Sky EV 01",
    disclaimer: DISCLAIMER,
    visits: SKY_VISITS,
    components: SHARED_COMPONENTS,
  },
};

export function resolveMaintenancePlanIdFromVehicleLabel(vehicleLabel: string): VehicleMaintenancePlanId | null {
  const text = vehicleLabel.trim().toLowerCase();
  if (!text) return null;
  if (/sky|aeolus/.test(text)) return "SKYEV01";
  if (/nammi|box/.test(text)) return "NAMMI01";
  return null;
}

export function getMaintenancePlan(planId: VehicleMaintenancePlanId): VehicleMaintenancePlanSpec {
  return VEHICLE_MAINTENANCE_PLANS[planId];
}