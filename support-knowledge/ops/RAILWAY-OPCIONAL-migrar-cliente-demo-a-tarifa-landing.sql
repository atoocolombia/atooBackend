-- =============================================================================
-- OPCIONAL — NO ejecutar con el script principal. Solo si Fernando confirma pasar
-- el cliente de prueba (p. ej. cliente@gmail.com) del canon demo ($50.000) al valor
-- landing Nammi ($900.000).
--
-- Efecto en cobros YA generados:
--   • Facturas "WalletInvoice" y líneas ya emitidas NO se recalculan (montos históricos).
--   • Pagos "WalletPayment" / allocaciones ya aplicadas NO cambian.
--   • Facturas PENDIENTES seguirán con el monto que tenían al crearse; las NUEVAS
--     obligaciones semanales (job "Generar obligaciones de la semana") usarán el
--     weeklyCanonCop de la tarifa ligada al contrato tras el UPDATE de vehicleRateId.
--   • Wompi / resumen legacy (ClientVehiclePlan) solo cambia si actualizas también
--     installmentAmountCop en "ClientVehiclePlan" (paso 2 abajo).
--   • Recomendación operativa: cerrar o ajustar manualmente facturas demo abiertas
--     antes de migrar, o aceptar una última semana a $50k y las siguientes a $900k.
-- =============================================================================

BEGIN;

-- Sustituir por el userId real del cliente de prueba:
-- SELECT id, email FROM "User" WHERE email = 'cliente@gmail.com';

-- 1) Contrato cartera → tarifa landing (no borra contrato ni pagos)
/*
UPDATE "FleetContract" fc
SET "vehicleRateId" = (SELECT id FROM "VehicleRate" WHERE code = 'LANDING_NAMMI_900K'),
    "updatedAt" = NOW()
WHERE fc."userId" = '<USER_ID_CLIENTE_DEMO>';
*/

-- 2) Plan portal legacy (solo si el portal usa resumen sin wallet o como respaldo)
/*
UPDATE "ClientVehiclePlan"
SET "installmentAmountCop" = 900000,
    "installmentCount" = 260,
    "depositAmountCop" = NULL,
    "updatedAt" = NOW()
WHERE "userId" = '<USER_ID_CLIENTE_DEMO>';
*/

-- Verificación
SELECT fc."userId", vr.code, vr."weeklyCanonCop"
FROM "FleetContract" fc
JOIN "VehicleRate" vr ON vr.id = fc."vehicleRateId"
WHERE fc."userId" = '<USER_ID_CLIENTE_DEMO>';

ROLLBACK;