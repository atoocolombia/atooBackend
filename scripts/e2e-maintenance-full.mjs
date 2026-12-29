#!/usr/bin/env node
/**
 * E2E mantenimientos + capturas reales. Postgres embebido en carpeta temporal.
 */
import { execSync, spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import bcrypt from "bcrypt";

const backendRoot = join(fileURLToPath(import.meta.url), "..", "..");
const frontendRoot = join(backendRoot, "..", "frontend");
const workDir = mkdtempSafe();
const pgDataDir = join(workDir, "pgdata");
const depsDir = join(workDir, "deps");

const PASS = "E2eTestPass1!";
const API_PORT = 4010;
const WEB_PORT = 4173;
const API_BASE = `http://127.0.0.1:${API_PORT}`;
const PREVIEW_URL = `http://127.0.0.1:${WEB_PORT}`;
const results = [];

function mkdtempSafe() {
  const base = join(tmpdir(), "atoo-maint-e2e-");
  const dir = `${base}${process.pid}-${Date.now()}`;
  mkdirSync(dir, { recursive: true });
  return dir;
}

function log(msg) {
  console.log(msg);
}

function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

function freeListenPort(port) {
  try {
    const pids = execSync(`lsof -ti :${port}`, { encoding: "utf8" }).trim();
    if (pids) {
      for (const pid of pids.split(/\s+/)) {
        try {
          process.kill(Number(pid), "SIGTERM");
        } catch {
          /* ignore */
        }
      }
    }
  } catch {
    /* puerto libre */
  }
}

function startVitePreview(cwd, env, port) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "npx",
      ["vite", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
      { cwd, env, stdio: ["ignore", "pipe", "pipe"] },
    );
    let previewUrl = "";
    const onData = (chunk) => {
      const text = chunk.toString();
      log(`[web] ${text.trimEnd()}`);
      const match = text.match(/https?:\/\/127\.0\.0\.1:\d+\//);
      if (match) previewUrl = match[0].replace(/\/$/, "");
      if (previewUrl) resolve({ child, previewUrl });
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.on("error", reject);
    child.on("exit", (code) => {
      if (!previewUrl) reject(new Error(`vite preview salió con código ${code ?? "?"}`));
    });
    setTimeout(() => {
      if (!previewUrl) reject(new Error("vite preview no publicó URL a tiempo"));
    }, 90_000);
  });
}

async function main() {
  let serverChild = null;
  let webChild = null;
  let pg = null;
  try {
    mkdirSync(depsDir, { recursive: true });
    execSync("npm install embedded-postgres@17.5.0-beta.15", {
      cwd: depsDir,
      stdio: "inherit",
    });

    const embeddedPath = join(depsDir, "node_modules", "embedded-postgres", "dist", "index.js");
    const { default: EmbeddedPostgres } = await import(pathToFileURL(embeddedPath).href);

    pg = new EmbeddedPostgres({
      databaseDir: pgDataDir,
      user: "postgres",
      password: "postgres",
      port: 54329,
      persistent: false,
    });
    await pg.initialise();
    await pg.start();

    const databaseUrl = "postgresql://postgres:postgres@127.0.0.1:54329/postgres";
    const serverEnv = {
      ...process.env,
      DATABASE_URL: databaseUrl,
      JWT_SECRET: "e2e-maint-secret",
      PORT: String(API_PORT),
      WALLET_CRON_ENABLED: "false",
    };

    execSync("npx prisma migrate deploy", { cwd: backendRoot, stdio: "inherit", env: serverEnv });

    const { PrismaClient } = await import("@prisma/client");
    const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    const hash = await bcrypt.hash(PASS, 4);

    const users = [
      { id: "USR-E2E-NAMMI", email: "nammi-e2e@example.test", userType: "USER" },
      { id: "USR-E2E-SKY", email: "sky-e2e@example.test", userType: "USER" },
      { id: "USR-E2E-NOKM", email: "nokm-e2e@example.test", userType: "USER" },
      { id: "USR-E2E-ANALYST", email: "analyst-e2e@example.test", userType: "ANALYST" },
    ];
    for (const u of users) {
      await prisma.user.upsert({
        where: { id: u.id },
        update: { passwordHash: hash, userType: u.userType, email: u.email },
        create: { ...u, passwordHash: hash },
      });
    }

    const delivered = new Date("2026-06-15T12:00:00.000Z");
    await prisma.clientVehiclePlan.createMany({
      data: [
        {
          userId: "USR-E2E-NAMMI",
          vehicleName: "Dongfeng Nammi",
          vin: "VNME2ENAMMI0001",
          deliveredAt: delivered,
          nextInspectionDueAt: new Date("2027-06-15T12:00:00.000Z"),
          installmentAmountCop: 900000,
          installmentCount: 260,
        },
        {
          userId: "USR-E2E-SKY",
          vehicleName: "Dongfeng Aeolus Sky EV 01",
          vin: "VNMSKYE2E00001",
          deliveredAt: new Date("2025-09-01T12:00:00.000Z"),
          nextInspectionDueAt: new Date("2026-09-01T12:00:00.000Z"),
        },
        {
          userId: "USR-E2E-NOKM",
          vehicleName: "Dongfeng Nammi",
          vin: "VNMNOKM00001",
          deliveredAt: delivered,
          nextInspectionDueAt: new Date("2027-06-15T12:00:00.000Z"),
        },
      ],
      skipDuplicates: true,
    });

    await prisma.vehicleOdometerReading.createMany({
      data: [
        {
          id: "od-nammi-1",
          userId: "USR-E2E-NAMMI",
          odometerKm: 4200,
          recordedAt: new Date("2026-12-20T12:00:00.000Z"),
          source: "CLIENT",
        },
        {
          id: "od-sky-1",
          userId: "USR-E2E-SKY",
          odometerKm: 14200,
          recordedAt: new Date("2026-12-20T12:00:00.000Z"),
          source: "CLIENT",
        },
      ],
      skipDuplicates: true,
    });

    await prisma.$disconnect();

    serverChild = spawn("npx", ["tsx", "src/server.ts"], {
      cwd: backendRoot,
      env: serverEnv,
      stdio: ["ignore", "pipe", "pipe"],
    });
    serverChild.stdout?.on("data", (c) => log(`[api] ${c.toString().trimEnd()}`));
    serverChild.stderr?.on("data", (c) => log(`[api:err] ${c.toString().trimEnd()}`));
    await waitForHealth(API_BASE, 120_000);

    const webEnv = {
      ...process.env,
      VITE_API_PROXY: API_BASE,
    };
    if (process.env.SKIP_FRONTEND_BUILD !== "1") {
      log("Compilando frontend para preview…");
      execSync("npm run build", { cwd: frontendRoot, stdio: "inherit", env: webEnv });
    }

    freeListenPort(WEB_PORT);
    let previewUrl = PREVIEW_URL;
    ({ child: webChild, previewUrl } = await startVitePreview(frontendRoot, webEnv, WEB_PORT));
    await waitForUrl(previewUrl, 30_000);

    async function login(email) {
      const res = await fetch(`${API_BASE}/api/v1/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password: PASS }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "login failed");
      return data.token;
    }

    const tokenNammi = await login("nammi-e2e@example.test");
    const tokenSky = await login("sky-e2e@example.test");
    const tokenNoKm = await login("nokm-e2e@example.test");
    const tokenAnalyst = await login("analyst-e2e@example.test");

    const nammiGet = await fetch(`${API_BASE}/api/v1/client/maintenance`, {
      headers: { Authorization: `Bearer ${tokenNammi}` },
    });
    const nammiBody = await nammiGet.json();
    record(
      "GET mantenimiento Nammi",
      nammiGet.ok && nammiBody.maintenance?.planId === "NAMMI01",
      `visitas=${nammiBody.maintenance?.visits?.length}`,
    );
    record(
      "Nammi 13 visitas y 16 componentes",
      nammiBody.maintenance?.visits?.length === 13 && nammiBody.maintenance?.components?.length === 16,
    );

    const skyGet = await fetch(`${API_BASE}/api/v1/client/maintenance`, {
      headers: { Authorization: `Bearer ${tokenSky}` },
    });
    const skyBody = await skyGet.json();
    const skyBrake = skyBody.maintenance?.components?.find((c) => c.id === "liquido-frenos");
    record(
      "Sky líquido frenos intervalo",
      Boolean(skyBrake?.intervalLabel?.includes("35.000") && skyBrake?.intervalLabel?.includes("21 meses")),
      skyBrake?.intervalLabel,
    );
    record(
      "Sky 12 visitas y 16 componentes",
      skyBody.maintenance?.visits?.length === 12 && skyBody.maintenance?.components?.length === 16,
    );

    const clientOdo = await fetch(`${API_BASE}/api/v1/client/maintenance/odometer`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenNammi}`, "Content-Type": "application/json" },
      body: JSON.stringify({ odometerKm: 99999 }),
    });
    record("Cliente no puede registrar km", clientOdo.status === 403);

    const batch = await fetch(`${API_BASE}/api/v1/analyst/maintenance/odometer/batch`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenAnalyst}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        readings: [
          { userId: "USR-E2E-NAMMI", odometerKm: 8500 },
          { userId: "USR-E2E-SKY", odometerKm: 14800 },
          { userId: "USR-E2E-NAMMI", odometerKm: 8000 },
        ],
      }),
    });
    const batchBody = await batch.json();
    const batchOk =
      batch.status === 200 &&
      batchBody.okCount === 2 &&
      batchBody.results?.find((r) => r.userId === "USR-E2E-NAMMI" && r.code === "ODOMETER_DECREASE");
    record("Batch analista: 2 OK y 1 km menor rechazado", Boolean(batchOk));

    const nammiAfter = await fetch(`${API_BASE}/api/v1/client/maintenance`, {
      headers: { Authorization: `Bearer ${tokenNammi}` },
    });
    const nammiAfterBody = await nammiAfter.json();
    record(
      "Cliente ve km actualizado por analista",
      nammiAfterBody.maintenance?.latestOdometerKm === 8500,
    );

    const snapRaw = execSync("npx tsx scripts/run-maintenance-snapshot.mjs USR-E2E-NAMMI", {
      cwd: backendRoot,
      env: serverEnv,
      encoding: "utf8",
    });
    const snap = JSON.parse(snapRaw.trim());
    record(
      "get_maintenance_snapshot refleja km tras registro analista",
      snap.latestOdometerKm === 8500 && snap.next != null,
    );

    const batchHigh = await fetch(`${API_BASE}/api/v1/analyst/maintenance/odometer/batch`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenAnalyst}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        readings: [{ userId: "USR-E2E-NAMMI", odometerKm: 12000 }],
      }),
    });
    record("Batch sube Nammi a 12.000 km", batchHigh.ok);

    const nammi12 = await fetch(`${API_BASE}/api/v1/client/maintenance`, {
      headers: { Authorization: `Bearer ${tokenNammi}` },
    });
    const nammi12Body = await nammi12.json();
    const overdue = nammi12Body.maintenance?.overdueVisits ?? [];
    const rem = nammi12Body.maintenance?.remainingVisits ?? [];
    record(
      "overdueVisits incluye 5.000 y 10.000 km",
      overdue.some((v) => v.id === "nammi-v-5000") && overdue.some((v) => v.id === "nammi-v-10000"),
    );
    record(
      "Se acerca es nammi-v-20000 (sin vencidos)",
      nammi12Body.maintenance?.next?.visitId === "nammi-v-20000" &&
        nammi12Body.maintenance?.next?.overdue === false,
    );
    record(
      "remainingVisits solo posteriores al próximo al día",
      rem.every((v) => v.targetKm > 20000) && !rem.some((v) => v.id === "nammi-v-10000"),
    );

    process.env.E2E_API_BASE = API_BASE;
    process.env.PREVIEW_URL = previewUrl;
    process.env.E2E_MAINT_PASSWORD = PASS;
    log("\nCapturando pantallas v4…");
    execSync("node capture-maintenance-v4.mjs", {
      cwd: join(frontendRoot, "test-voice"),
      stdio: "inherit",
      env: {
        ...process.env,
        E2E_API_BASE: API_BASE,
        PREVIEW_URL: previewUrl,
        E2E_MAINT_PASSWORD: PASS,
      },
    });
    record("Capturas v4 PNG (3 archivos)", true);

    const uiMod = await import(
      pathToFileURL(join(frontendRoot, "test-voice", "e2e-analyst-maintenance-ui.mjs")).href,
    );
    const uiResults = await uiMod.runAnalystMaintenanceUiE2e();
    for (const r of uiResults) {
      record(`UI: ${r.name}`, r.ok, r.detail);
    }

    const analystRec = await fetch(`${API_BASE}/api/v1/analyst/maintenance/record`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenAnalyst}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: "USR-E2E-SKY",
        planItemKey: "sky-v-5000",
        performedAt: "2025-11-20T12:00:00.000Z",
        odometerKm: 5100,
      }),
    });
    record("Analista registra mantenimiento", analystRec.status === 201);

    const skyAfter = await fetch(`${API_BASE}/api/v1/client/maintenance`, {
      headers: { Authorization: `Bearer ${tokenSky}` },
    });
    const skyAfterBody = await skyAfter.json();
    record(
      "Mantenimiento hecho aparece en completedVisits",
      skyAfterBody.maintenance?.completedVisits?.some((v) => v.visitId === "sky-v-5000"),
    );
    record(
      "Dashboard tiene completedVisits y remainingVisits",
      Array.isArray(nammiAfterBody.maintenance?.remainingVisits) &&
        Array.isArray(nammiAfterBody.maintenance?.completedVisits),
    );

    const fleet = await fetch(`${API_BASE}/api/v1/analyst/maintenance/fleet-odometer`, {
      headers: { Authorization: `Bearer ${tokenAnalyst}` },
    });
    const fleetBody = await fleet.json();
    record(
      "Fleet odometer lista entregados",
      fleet.ok && fleetBody.rows?.length >= 3,
    );

    const nammiSeesSky = await fetch(`${API_BASE}/api/v1/analyst/maintenance/client/USR-E2E-SKY`, {
      headers: { Authorization: `Bearer ${tokenNammi}` },
    });
    record("Cliente no puede usar API analista", nammiSeesSky.status === 401 || nammiSeesSky.status === 403);

    const cross = await fetch(`${API_BASE}/api/v1/client/maintenance`, {
      headers: { Authorization: `Bearer ${tokenNammi}` },
    });
    const crossSkyPlan = (await cross.json()).maintenance?.planId;
    record("Cliente Nammi no ve plan Sky", crossSkyPlan === "NAMMI01");

    const nokm = await fetch(`${API_BASE}/api/v1/client/maintenance`, {
      headers: { Authorization: `Bearer ${tokenNoKm}` },
    });
    const nokmBody = await nokm.json();
    record("Sin km needsOdometer", nokmBody.maintenance?.needsOdometer === true);

    const failed = results.filter((r) => !r.ok);
    log(`\nE2E: ${results.length - failed.length}/${results.length} OK`);
    if (failed.length) process.exitCode = 1;
  } finally {
    if (webChild) webChild.kill("SIGTERM");
    if (serverChild) serverChild.kill("SIGTERM");
    if (pg) await pg.stop().catch(() => {});
    try {
      rmSync(workDir, { recursive: true, force: true });
      log(`Carpeta temporal eliminada: ${workDir}`);
    } catch {
      log(`No se pudo borrar ${workDir}`);
    }
  }
}

async function waitForHealth(base, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${base}/health`);
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("Backend no respondió a /health");
}

async function waitForUrl(url, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status === 404) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Frontend no respondió en ${url}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});