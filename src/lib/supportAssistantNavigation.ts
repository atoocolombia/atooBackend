import {
  getClientPortalDefaultDashboardView,
  isClientPortalProgressTabVisible,
  normalizeClientDashboardView,
} from "./clientPortalDashboardConfig.js";
import {
  buildPaymentsDashboardHref,
  extractPaymentAmountCopFromText,
  formatPaymentNavLabel,
} from "./supportAssistantPaymentNav.js";

export type SupportNavDestinationId =
  | "portal_application"
  | "portal_practical_test"
  | "portal_waiting_delivery"
  | "dashboard_progress"
  | "dashboard_vehicle"
  | "dashboard_payments"
  | "dashboard_inspections"
  | "dashboard_maintenance"
  | "dashboard_documents"
  | "dashboard_training"
  | "dashboard_settings";

export type SupportNavDestination = {
  id: SupportNavDestinationId;
  label: string;
  /** Ruta React Router (sin query). */
  path: string;
  /** Vista del dashboard (`progress` = sin query). */
  dashboardView?: string;
};

export const SUPPORT_NAV_DESTINATIONS: SupportNavDestination[] = [
  { id: "portal_application", label: "Mi solicitud", path: "/solicitud" },
  { id: "portal_practical_test", label: "Prueba práctica", path: "/prueba-practica" },
  { id: "portal_waiting_delivery", label: "Espera de entrega", path: "/espera-entrega" },
  { id: "dashboard_progress", label: "Mi progreso", path: "/dashboard", dashboardView: "progress" },
  { id: "dashboard_vehicle", label: "Mi vehículo", path: "/dashboard", dashboardView: "vehicle" },
  { id: "dashboard_payments", label: "Pagos y cartera", path: "/dashboard", dashboardView: "payments" },
  { id: "dashboard_inspections", label: "Revisiones", path: "/dashboard", dashboardView: "inspections" },
  { id: "dashboard_maintenance", label: "Mantenimientos", path: "/dashboard", dashboardView: "maintenance" },
  { id: "dashboard_documents", label: "Documentos", path: "/dashboard", dashboardView: "documents" },
  { id: "dashboard_training", label: "Capacitaciones", path: "/dashboard", dashboardView: "training" },
  { id: "dashboard_settings", label: "Configuración", path: "/dashboard", dashboardView: "settings" },
];

const BY_ID = new Map(SUPPORT_NAV_DESTINATIONS.map((d) => [d.id, d]));

export function resolveSupportNavDestination(
  rawId: string,
): SupportNavDestination | null {
  const id = normalizeSupportNavDestinationId(rawId) as SupportNavDestinationId;
  return BY_ID.get(id) ?? null;
}

export function buildSupportNavHref(dest: SupportNavDestination): string {
  if (dest.path !== "/dashboard" || !dest.dashboardView) return dest.path;
  const view = normalizeClientDashboardView(dest.dashboardView) || dest.dashboardView;
  const defaultView = getClientPortalDefaultDashboardView();
  if (view === defaultView) return dest.path;
  return `${dest.path}?view=${encodeURIComponent(view)}`;
}

function visibleSupportNavDestinations(): SupportNavDestination[] {
  if (isClientPortalProgressTabVisible()) return SUPPORT_NAV_DESTINATIONS;
  return SUPPORT_NAV_DESTINATIONS.filter((d) => d.id !== "dashboard_progress");
}

export function normalizeSupportNavDestinationId(rawId: string): string {
  if (rawId.trim() === "dashboard_progress" && !isClientPortalProgressTabVisible()) {
    return "dashboard_payments";
  }
  return rawId.trim();
}

export type SupportChatNavigateAction = {
  type: "navigate";
  destinationId: SupportNavDestinationId;
  label: string;
  href: string;
};

export function toNavigateAction(
  destinationId: string,
  labelOverride?: string,
  opts?: { paymentAmountCop?: number | null },
): SupportChatNavigateAction | null {
  const dest = resolveSupportNavDestination(destinationId);
  if (!dest) return null;
  const amount =
    dest.id === "dashboard_payments" && opts?.paymentAmountCop != null && opts.paymentAmountCop > 0
      ? Math.round(opts.paymentAmountCop)
      : null;
  return {
    type: "navigate",
    destinationId: dest.id,
    label: labelOverride?.trim() || (amount ? formatPaymentNavLabel(amount) : dest.label),
    href:
      dest.id === "dashboard_payments" && amount
        ? buildPaymentsDashboardHref(amount)
        : buildSupportNavHref(dest),
  };
}

export function listSupportNavForPrompt(): string {
  return visibleSupportNavDestinations().map(
    (d) => `- ${d.id}: ${d.label} (${buildSupportNavHref(d)})`,
  ).join("\n");
}

export function listSupportNavDestinationsForApi(): Array<{
  id: string;
  label: string;
  href: string;
}> {
  return visibleSupportNavDestinations().map((d) => ({
    id: d.id,
    label: d.label,
    href: buildSupportNavHref(d),
  }));
}

/** Heurística para el fallback sin function calling. */
export function inferNavigationActionsFromText(
  text: string,
): SupportChatNavigateAction[] {
  const q = text.toLowerCase();
  const actions: SupportChatNavigateAction[] = [];
  const payAmount = extractPaymentAmountCopFromText(text);
  const wantsPay = /pagar|abonar|adelant|wompi|pago\s+de|pago\s+parcial|abono/i.test(q);

  const push = (
    id: SupportNavDestinationId,
    label?: string,
    opts?: { paymentAmountCop?: number | null },
  ) => {
    const a = toNavigateAction(id, label, opts);
    if (a && !actions.some((x) => x.destinationId === a.destinationId)) actions.push(a);
  };

  if (wantsPay || /pagos|cartera|cuotas|factura|saldo|dep[oó]sito/i.test(q)) {
    push("dashboard_payments", formatPaymentNavLabel(payAmount), { paymentAmountCop: payAmount });
  }
  if (/veh[ií]culo|mi carro|placa|vin/i.test(q)) push("dashboard_vehicle", "Ver mi vehículo");
  if (/revisi[oó]n|taller|inspecci/i.test(q)) push("dashboard_inspections", "Ver revisiones");
  if (/mantenimiento|aceite|frenos|filtro|refrigerante|llantas|plumillas|reductor|od[oó]metro/i.test(q)) {
    push("dashboard_maintenance", "Ver mantenimientos");
  }
  if (/documento|contrato pdf|papeles/i.test(q)) push("dashboard_documents", "Ver documentos");
  if (/progreso|avance del plan/i.test(q)) {
    if (isClientPortalProgressTabVisible()) {
      push("dashboard_progress", "Ver mi progreso");
    } else {
      push("dashboard_payments", "Ver pagos y cartera");
    }
  }
  if (/configuraci[oó]n|perfil|contrase/i.test(q)) push("dashboard_settings", "Configuración");
  if (/capacitaci[oó]n|curso|video/i.test(q)) push("dashboard_training", "Capacitaciones");
  if (/solicitud|postulaci/i.test(q)) push("portal_application", "Mi solicitud");
  if (/prueba pr[aá]ctica/i.test(q)) push("portal_practical_test", "Prueba práctica");
  if (/entrega|espera/i.test(q)) push("portal_waiting_delivery", "Estado de entrega");

  return actions.slice(0, 2);
}