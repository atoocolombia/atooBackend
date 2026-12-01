import { isWalletEngineEnabled } from "./walletFeature.js";
import { refreshWalletInvoiceStatuses } from "./walletAllocate.js";
import { generateWeeklyInvoices } from "./walletInvoicing.js";

const BOGOTA_TZ = "America/Bogota";

type BogotaClock = {
  ymd: string;
  weekday: number;
  hour: number;
  minute: number;
};

function readBogotaClock(now = new Date()): BogotaClock {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: BOGOTA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const y = pick("year");
  const m = pick("month");
  const d = pick("day");
  const weekdayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const weekday = weekdayMap[pick("weekday")] ?? 0;
  const hour = Number(pick("hour"));
  const minute = Number(pick("minute"));

  return { ymd: `${y}-${m}-${d}`, weekday, hour, minute };
}

/** Evita ejecutar el mismo job dos veces el mismo día (proceso único). */
const lastRunKeys = new Set<string>();

function shouldRunOncePerDay(job: string, ymd: string): boolean {
  const key = `${job}:${ymd}`;
  if (lastRunKeys.has(key)) return false;
  lastRunKeys.add(key);
  return true;
}

async function runWalletCronTick(now = new Date()): Promise<void> {
  if (!isWalletEngineEnabled()) return;
  if (process.env.WALLET_CRON_ENABLED !== "true") return;

  const clock = readBogotaClock(now);

  try {
    // Lunes 06:00 — generar obligaciones de la semana anterior
    if (clock.weekday === 1 && clock.hour === 6 && clock.minute < 5) {
      if (shouldRunOncePerDay("generate-invoices", clock.ymd)) {
        const result = await generateWeeklyInvoices(now);
        console.log(
          `[wallet-cron] Facturación semanal: creadas=${result.created} omitidas=${result.skipped}`,
        );
      }
    }

    // Diario 07:00 — actualizar mora / estados
    if (clock.hour === 7 && clock.minute < 5) {
      if (shouldRunOncePerDay("refresh-statuses", clock.ymd)) {
        const updated = await refreshWalletInvoiceStatuses();
        console.log(`[wallet-cron] Estados de obligación actualizados: ${updated}`);
      }
    }

    // Domingo 23:58 — cierre pre-mora
    if (clock.weekday === 0 && clock.hour === 23 && clock.minute >= 58) {
      if (shouldRunOncePerDay("sunday-close", clock.ymd)) {
        const updated = await refreshWalletInvoiceStatuses();
        console.log(`[wallet-cron] Cierre dominical: ${updated} obligaciones revisadas`);
      }
    }
  } catch (err) {
    console.error("[wallet-cron]", err instanceof Error ? err.message : err);
  }
}

export function startWalletCron(): void {
  if (!isWalletEngineEnabled()) {
    console.log("[wallet-cron] Motor desactivado (WALLET_ENGINE_V1)");
    return;
  }
  if (process.env.WALLET_CRON_ENABLED !== "true") {
    console.log("[wallet-cron] Cron inactivo (define WALLET_CRON_ENABLED=true para automatizar)");
    return;
  }

  const intervalMs = Number(process.env.WALLET_CRON_POLL_MS ?? 60_000);
  console.log(`[wallet-cron] Activo; revisión cada ${intervalMs} ms (hora ${BOGOTA_TZ})`);
  setInterval(() => {
    void runWalletCronTick();
  }, intervalMs);
  void runWalletCronTick();
}