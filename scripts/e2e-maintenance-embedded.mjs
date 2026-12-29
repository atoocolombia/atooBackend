#!/usr/bin/env node
/**
 * E2E mantenimientos: Postgres embebido en carpeta temporal (sin tocar prod/staging).
 */
import { execSync, spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import bcrypt from "bcrypt";

const backendRoot = join(fileURLToPath(import.meta.url), "..", "..");
const workDir = mkdtempSafe();
const pgDataDir = join(workDir, "pgdata");
const depsDir = join(workDir, "deps");

const PASS = "E2eTestPass1!";
const PORT = 4010;
const BASE = `http://127.0.0.1:${PORT}`;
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

async function main() {
  let serverChild = null;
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
    const env = {
      ...process.env,
      DATABASE_URL: databaseUrl,
      JWT_SECRET: "e2e-maint-secret",
      PORT: String(PORT),
      WALLET_CRON_ENABLED: "false",
    };

    execSync("npx prisma migrate deploy", { cwd: backendRoot, stdio: "inherit", env });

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

    serverChild = spawn("npx", ["tsx", "src/server.ts"], { cwd: backendRoot, env, stdio: ["ignore", "pipe", "pipe"] });
    serverChild.stdout?.on("data", (chunk) => log(`[server] ${chunk.toString().trimEnd()}`));
    serverChild.stderr?.on("data", (chunk) => log(`[server:err] ${chunk.toString().trimEnd()}`));
    await waitForHealth(BASE, 120_000);

    async function login(email) {
      const res = await fetch(`${BASE}/api/v1/auth/login`, {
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

    const nammiGet = await fetch(`${BASE}/api/v1/client/maintenance`, {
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

    const skyGet = await fetch(`${BASE}/api/v1/client/maintenance`, {
      headers: { Authorization: `Bearer ${tokenSky}` },
    });
    const skyBody = await skyGet.json();
    const skyBrake = skyBody.maintenance?.components?.find((c) => c.id === "liquido-frenos");
    record(
      "Sky líquido frenos intervalo",
      Boolean(skyBrake?.intervalLabel?.includes("35.000") && skyBrake?.intervalLabel?.includes("21 meses")),
      skyBrake?.intervalLabel,
    );

    const postKm = await fetch(`${BASE}/api/v1/client/maintenance/odometer`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenNammi}`, "Content-Type": "application/json" },
      body: JSON.stringify({ odometerKm: 4300 }),
    });
    record("POST odómetro válido", postKm.status === 201);

    const postLow = await fetch(`${BASE}/api/v1/client/maintenance/odometer`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenNammi}`, "Content-Type": "application/json" },
      body: JSON.stringify({ odometerKm: 4000 }),
    });
    const lowBody = await postLow.json();
    record("POST odómetro menor → 409", postLow.status === 409 && lowBody.code === "ODOMETER_DECREASE");

    const analystRec = await fetch(`${BASE}/api/v1/analyst/maintenance/record`, {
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

    const cross = await fetch(`${BASE}/api/v1/client/maintenance`, {
      headers: { Authorization: `Bearer ${tokenNammi}` },
    });
    const crossSkyPlan = (await cross.json()).maintenance?.planId;
    record("Cliente Nammi no ve plan Sky", crossSkyPlan === "NAMMI01");

    const nokm = await fetch(`${BASE}/api/v1/client/maintenance`, {
      headers: { Authorization: `Bearer ${tokenNoKm}` },
    });
    const nokmBody = await nokm.json();
    record("Sin km needsOdometer", nokmBody.maintenance?.needsOdometer === true);

    const failed = results.filter((r) => !r.ok);
    if (failed.length) process.exitCode = 1;
    log(`\nE2E: ${results.length - failed.length}/${results.length} OK`);
    log(`E2E_API_BASE=${BASE}`);
  } finally {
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

main().catch((err) => {
  console.error(err);
  process.exit(1);
});