import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";

dotenv.config();
const prisma = new PrismaClient();
const sqlPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../support-knowledge/ops/railway_copia-apply-tarifas-landing.sql",
);
const statements = fs
  .readFileSync(sqlPath, "utf8")
  .split(";")
  .map((s) => s.trim())
  .filter((s) => s && !s.startsWith("--"));

try {
  await prisma.$executeRawUnsafe("BEGIN");
  for (const stmt of statements) {
    await prisma.$executeRawUnsafe(`${stmt};`);
  }
  const rates = await prisma.$queryRawUnsafe(
    `SELECT code, "weeklyCanonCop" FROM "VehicleRate" WHERE code LIKE 'LANDING_%' ORDER BY code`,
  );
  const demo = await prisma.$queryRawUnsafe(`
    SELECT u.email, vr.code AS rate_code, vr."weeklyCanonCop", p."installmentAmountCop", p."installmentCount",
           (SELECT "weeklyCanonCop" FROM "VehicleRate" WHERE code='DEMO_NAMMI_50K') AS demo_rate_unchanged
    FROM "User" u
    LEFT JOIN "FleetContract" fc ON fc."userId"=u.id
    LEFT JOIN "VehicleRate" vr ON vr.id=fc."vehicleRateId"
    LEFT JOIN "ClientVehiclePlan" p ON p."userId"=u.id
  WHERE lower(u.email)='cliente@gmail.com'`);
  console.log("LANDING rates:", rates);
  console.log("cliente@gmail.com:", demo);
  await prisma.$executeRawUnsafe("ROLLBACK");
  console.log("OK SQL verify (rolled back)");
} catch (e) {
  try {
    await prisma.$executeRawUnsafe("ROLLBACK");
  } catch {
    /* ignore */
  }
  console.error("FAIL", e);
  process.exit(1);
} finally {
  await prisma.$disconnect();
}