/** Lunes 00:00 → domingo fin (exclusivo lunes siguiente) en hora America/Bogota. */
export function bogotaCalendarParts(d: Date): { year: number; month: number; day: number; weekday: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    weekday: "short",
  }).formatToParts(d);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }
  const weekdayMap: Record<string, number> = {
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
    Sun: 7,
  };
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    weekday: weekdayMap[map.weekday ?? "Mon"] ?? 1,
  };
}

/** Medianoche en Bogotá (UTC-5 sin DST) como instante UTC. */
export function bogotaMidnightUtc(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day, 5, 0, 0, 0));
}

export function currentBogotaWeekRange(now = new Date()): { start: Date; end: Date; label: string } {
  const { year, month, day, weekday } = bogotaCalendarParts(now);
  const mondayDay = day - (weekday - 1);
  const start = bogotaMidnightUtc(year, month, mondayDay);
  const end = new Date(start.getTime() + 7 * 86_400_000);
  const endLabelParts = bogotaCalendarParts(new Date(end.getTime() - 86_400_000));
  const label = `${year}-${String(month).padStart(2, "0")}-${String(mondayDay).padStart(2, "0")}`;
  void endLabelParts;
  return { start, end, label };
}

export function isInstantInBogotaWeek(instant: Date, week: { start: Date; end: Date }): boolean {
  return instant.getTime() >= week.start.getTime() && instant.getTime() < week.end.getTime();
}