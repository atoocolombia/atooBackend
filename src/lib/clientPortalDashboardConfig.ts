/** Vista del dashboard conductor: tab Mi Progreso y vista por defecto sin `?view`. */

export function isClientPortalProgressTabVisible(): boolean {
  return process.env.CLIENT_PORTAL_SHOW_DASHBOARD_PROGRESS?.trim().toLowerCase() === "true";
}

export function getClientPortalDefaultDashboardView(): string {
  if (isClientPortalProgressTabVisible()) return "progress";
  const fromEnv = process.env.CLIENT_PORTAL_DEFAULT_DASHBOARD_VIEW?.trim();
  return fromEnv || "payments";
}

/** Mapea vistas ocultas o legacy (`?view=progress`) a la vista de inicio actual. */
export function normalizeClientDashboardView(view: string | null | undefined): string {
  const raw = view?.trim() || "";
  if (raw === "progress" && !isClientPortalProgressTabVisible()) {
    return getClientPortalDefaultDashboardView();
  }
  return raw;
}