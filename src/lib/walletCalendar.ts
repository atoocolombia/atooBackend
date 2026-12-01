const BOGOTA_UTC_OFFSET_HOURS = 5;

type Ymd = { y: number; m: number; d: number };

function zonedYmd(reference: Date): Ymd {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(reference);
  const num = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { y: num("year"), m: num("month"), d: num("day") };
}

/** Día de la semana en Bogotá: 0 = domingo, 1 = lunes, … */
function zonedWeekday(reference: Date): number {
  const label = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Bogota",
    weekday: "short",
  }).format(reference);
  const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return map[label] ?? 0;
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function addDaysYmd(start: Ymd, delta: number): Ymd {
  const utc = Date.UTC(start.y, start.m - 1, start.d + delta);
  const d = new Date(utc);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
}

/** Instantánea UTC que representa fecha/hora civil en Bogotá (Colombia UTC−5). */
export function bogotaLocalToUtc(ymd: Ymd, h = 0, min = 0, sec = 0, ms = 0): Date {
  return new Date(Date.UTC(ymd.y, ymd.m - 1, ymd.d, h + BOGOTA_UTC_OFFSET_HOURS, min, sec, ms));
}

export type WeeklyBillingWindow = {
  serviceStart: Date;
  serviceEnd: Date;
  paymentDueAt: Date;
};

/**
 * Si el job corre un lunes (o cualquier día de la semana de pago), genera la ventana para la
 * semana de servicio **anterior** (lun–dom) y vencimiento viernes 23:55 de la semana actual de pago.
 */
export function resolveWeeklyBillingWindow(reference: Date = new Date()): WeeklyBillingWindow {
  const today = zonedYmd(reference);
  const weekday = zonedWeekday(reference);
  const daysFromMonday = weekday === 0 ? 6 : weekday - 1;
  const mondayThisWeek = addDaysYmd(today, -daysFromMonday);

  const serviceStart = bogotaLocalToUtc(addDaysYmd(mondayThisWeek, -7), 0, 0, 0, 0);
  const serviceEnd = bogotaLocalToUtc(mondayThisWeek, 0, 0, 0, -1);
  const fridayThisWeek = addDaysYmd(mondayThisWeek, 4);
  const paymentDueAt = bogotaLocalToUtc(fridayThisWeek, 23, 55, 59, 999);

  return { serviceStart, serviceEnd, paymentDueAt };
}

export function formatServicePeriodLabel(serviceStart: Date, serviceEnd: Date): string {
  const opts: Intl.DateTimeFormatOptions = {
    timeZone: "America/Bogota",
    day: "numeric",
    month: "short",
    year: "numeric",
  };
  const a = new Intl.DateTimeFormat("es-CO", opts).format(serviceStart);
  const b = new Intl.DateTimeFormat("es-CO", opts).format(serviceEnd);
  return `${a} – ${b}`;
}