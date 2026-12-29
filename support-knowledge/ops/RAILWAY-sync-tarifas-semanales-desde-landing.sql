-- =============================================================================
-- Sincronizar tarifas de COBRO (cartera) con la landing — solo lectura previa + INSERT.
-- Fuente de verdad comercial: tabla "CatalogVehicle" (API GET /api/v1/landing/vehicles).
-- NO modifica: "FleetContract", "ClientVehiclePlan", "ClientPayment", "WalletPayment".
-- Ejecutar en consola SQL de Railway (producción) dentro de una transacción.
-- =============================================================================

BEGIN;

-- --- ANTES: catálogo landing vs tarifas cartera activas ---
SELECT 'CatalogVehicle (landing)' AS section;
SELECT id, slug, name, type, "weeklyPriceCop", active
FROM "CatalogVehicle"
ORDER BY "sortOrder", id;

SELECT 'VehicleRate (cartera)' AS section;
SELECT id, code, label, "vehicleCategory", "weeklyCanonCop", active, "validFrom"
FROM "VehicleRate"
ORDER BY "validFrom" DESC, code;

SELECT 'FleetContract (no se tocan)' AS section;
SELECT fc.id, fc."userId", fc."vehiclePlate", fc."vehicleCategory", fc.status,
       vr.code AS rate_code, vr."weeklyCanonCop"
FROM "FleetContract" fc
JOIN "VehicleRate" vr ON vr.id = fc."vehicleRateId";

SELECT 'ClientVehiclePlan (no se tocan)' AS section;
SELECT "userId", "vehicleName", "installmentAmountCop", "installmentCount", "depositAmountCop"
FROM "ClientVehiclePlan";

-- --- Tarifas oficiales alineadas a landing (idempotente por code) ---
-- Nammi: $900.000/semana · Sky EV01: $1.100.000/semana (valores actuales en prod API dic-2025).

INSERT INTO "VehicleRate" (
  id, code, label, "vehicleCategory", "weeklyCanonCop", "includedKm", "extraKmRateCop",
  "validFrom", active, "createdAt", "updatedAt"
)
VALUES (
  'RATE-LANDING-NAMMI-900K',
  'LANDING_NAMMI_900K',
  'Dongfeng Nammi (landing)',
  'NAMMI',
  900000,
  5500,
  400,
  NOW(),
  true,
  NOW(),
  NOW()
)
ON CONFLICT (code) DO UPDATE SET
  label = EXCLUDED.label,
  "vehicleCategory" = EXCLUDED."vehicleCategory",
  "weeklyCanonCop" = EXCLUDED."weeklyCanonCop",
  "includedKm" = EXCLUDED."includedKm",
  "extraKmRateCop" = EXCLUDED."extraKmRateCop",
  active = true,
  "updatedAt" = NOW();

INSERT INTO "VehicleRate" (
  id, code, label, "vehicleCategory", "weeklyCanonCop", "includedKm", "extraKmRateCop",
  "validFrom", active, "createdAt", "updatedAt"
)
VALUES (
  'RATE-LANDING-SKY-1100K',
  'LANDING_SKY_1100K',
  'Dongfeng Aeolus Sky EV 01 (landing)',
  'CAMIONETA',
  1100000,
  5500,
  400,
  NOW(),
  true,
  NOW(),
  NOW()
)
ON CONFLICT (code) DO UPDATE SET
  label = EXCLUDED.label,
  "vehicleCategory" = EXCLUDED."vehicleCategory",
  "weeklyCanonCop" = EXCLUDED."weeklyCanonCop",
  "includedKm" = EXCLUDED."includedKm",
  "extraKmRateCop" = EXCLUDED."extraKmRateCop",
  active = true,
  "updatedAt" = NOW();

-- Opcional: desactivar tarifa demo para NUEVOS contratos (no altera contratos ya ligados a DEMO_NAMMI_50K).
-- Descomenta solo si Fernando confirma que no habrá más altas con tarifa demo:
-- UPDATE "VehicleRate" SET active = false, "updatedAt" = NOW() WHERE code = 'DEMO_NAMMI_50K';

-- --- DESPUÉS ---
SELECT 'VehicleRate después' AS section;
SELECT id, code, label, "vehicleCategory", "weeklyCanonCop", active
FROM "VehicleRate"
ORDER BY code;

-- Revisar antes de COMMIT; ROLLBACK si algo no cuadra.
-- COMMIT;
ROLLBACK;  -- ← quitar esta línea y usar COMMIT cuando Fernando apruebe