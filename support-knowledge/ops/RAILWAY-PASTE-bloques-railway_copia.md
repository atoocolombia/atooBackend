# Bloques para consola Railway Postgres (`railway_copia`)

Prefijo en cada línea (mismo socket que indicó Fernando):

`env -u PGHOST -u PGHOSTADDR -u PGPASSWORD psql -P pager=off -h /var/run/postgresql -U postgres -d railway_copia`

## a) Respaldo

```bash
env -u PGHOST -u PGHOSTADDR -u PGPASSWORD pg_dump -Fc -f /tmp/railway_copia_antes_tarifas_$(date +%Y%m%d_%H%M).dump -h /var/run/postgresql -U postgres railway_copia
```

**Esperado:** archivo `/tmp/railway_copia_antes_tarifas_*.dump` sin error en stderr.

## b) Vista previa (no guarda)

```bash
env -u PGHOST -u PGHOSTADDR -u PGPASSWORD psql -P pager=off -h /var/run/postgresql -U postgres -d railway_copia -v ON_ERROR_STOP=1 -c "BEGIN; INSERT INTO \"VehicleRate\" (id,code,label,\"vehicleCategory\",\"weeklyCanonCop\",\"includedKm\",\"extraKmRateCop\",\"validFrom\",active,\"createdAt\",\"updatedAt\") VALUES ('RATE-LANDING-NAMMI-900K','LANDING_NAMMI_900K','Dongfeng Nammi (landing)','NAMMI',900000,5500,400,NOW(),true,NOW(),NOW()) ON CONFLICT (code) DO UPDATE SET \"weeklyCanonCop\"=EXCLUDED.\"weeklyCanonCop\",active=true,\"updatedAt\"=NOW(); INSERT INTO \"VehicleRate\" (id,code,label,\"vehicleCategory\",\"weeklyCanonCop\",\"includedKm\",\"extraKmRateCop\",\"validFrom\",active,\"createdAt\",\"updatedAt\") VALUES ('RATE-LANDING-SKY-1100K','LANDING_SKY_1100K','Dongfeng Aeolus Sky EV 01 (landing)','CAMIONETA',1100000,5500,400,NOW(),true,NOW(),NOW()) ON CONFLICT (code) DO UPDATE SET \"weeklyCanonCop\"=EXCLUDED.\"weeklyCanonCop\",active=true,\"updatedAt\"=NOW(); SELECT code,\"weeklyCanonCop\" FROM \"VehicleRate\" WHERE code LIKE 'LANDING_%' ORDER BY 1; ROLLBACK;"
```

**Esperado:** 2 filas `LANDING_NAMMI_900K|900000` y `LANDING_SKY_1100K|1100000`, luego `ROLLBACK`.

## c) Aplicar

```bash
env -u PGHOST -u PGHOSTADDR -u PGPASSWORD psql -P pager=off -h /var/run/postgresql -U postgres -d railway_copia -v ON_ERROR_STOP=1 -c "BEGIN; INSERT INTO \"VehicleRate\" (id,code,label,\"vehicleCategory\",\"weeklyCanonCop\",\"includedKm\",\"extraKmRateCop\",\"validFrom\",active,\"createdAt\",\"updatedAt\") VALUES ('RATE-LANDING-NAMMI-900K','LANDING_NAMMI_900K','Dongfeng Nammi (landing)','NAMMI',900000,5500,400,NOW(),true,NOW(),NOW()) ON CONFLICT (code) DO UPDATE SET label=EXCLUDED.label,\"weeklyCanonCop\"=EXCLUDED.\"weeklyCanonCop\",active=true,\"updatedAt\"=NOW(); INSERT INTO \"VehicleRate\" (id,code,label,\"vehicleCategory\",\"weeklyCanonCop\",\"includedKm\",\"extraKmRateCop\",\"validFrom\",active,\"createdAt\",\"updatedAt\") VALUES ('RATE-LANDING-SKY-1100K','LANDING_SKY_1100K','Dongfeng Aeolus Sky EV 01 (landing)','CAMIONETA',1100000,5500,400,NOW(),true,NOW(),NOW()) ON CONFLICT (code) DO UPDATE SET label=EXCLUDED.label,\"weeklyCanonCop\"=EXCLUDED.\"weeklyCanonCop\",active=true,\"updatedAt\"=NOW(); UPDATE \"FleetContract\" fc SET \"vehicleRateId\"=(SELECT id FROM \"VehicleRate\" WHERE code='LANDING_NAMMI_900K'),\"updatedAt\"=NOW() FROM \"User\" u WHERE u.id=fc.\"userId\" AND lower(u.email)='cliente@gmail.com' AND fc.\"vehicleCategory\"='NAMMI'; UPDATE \"FleetContract\" fc SET \"vehicleRateId\"=(SELECT id FROM \"VehicleRate\" WHERE code='LANDING_SKY_1100K'),\"updatedAt\"=NOW() FROM \"User\" u WHERE u.id=fc.\"userId\" AND lower(u.email)='cliente@gmail.com' AND fc.\"vehicleCategory\"='CAMIONETA'; UPDATE \"ClientVehiclePlan\" p SET \"installmentAmountCop\"=CASE WHEN fc.\"vehicleCategory\"='CAMIONETA' THEN 1100000 WHEN fc.\"vehicleCategory\"='NAMMI' THEN 900000 WHEN p.\"vehicleName\" ILIKE '%sky%' OR p.\"vehicleName\" ILIKE '%aeolus%' THEN 1100000 WHEN p.\"vehicleName\" ILIKE '%nammi%' THEN 900000 ELSE 900000 END,\"installmentCount\"=260,\"depositAmountCop\"=NULL,\"updatedAt\"=NOW() FROM \"User\" u LEFT JOIN \"FleetContract\" fc ON fc.\"userId\"=u.id WHERE p.\"userId\"=u.id AND lower(u.email)='cliente@gmail.com'; COMMIT;"
```

**Esperado:** `BEGIN` … `COMMIT`. Sin errores `ON_ERROR_STOP`.

**Nota:** no modifica `ClientPayment` ni `WalletPayment`. Facturas ya emitidas conservan montos (p. ej. canon 50.000 en semana en curso); **la próxima** obligación semanal generada usará 900.000/1.100.000.

## d) Verificar

```bash
env -u PGHOST -u PGHOSTADDR -u PGPASSWORD psql -P pager=off -h /var/run/postgresql -U postgres -d railway_copia -c "SELECT cv.id,cv.name,cv.\"weeklyPriceCop\" FROM \"CatalogVehicle\" cv ORDER BY cv.\"sortOrder\"; SELECT vr.code,vr.\"weeklyCanonCop\",vr.active FROM \"VehicleRate\" vr ORDER BY vr.code; SELECT u.email,vr.code AS contrato_tarifa,vr.\"weeklyCanonCop\",p.\"installmentAmountCop\",p.\"installmentCount\" FROM \"User\" u LEFT JOIN \"FleetContract\" fc ON fc.\"userId\"=u.id LEFT JOIN \"VehicleRate\" vr ON vr.id=fc.\"vehicleRateId\" LEFT JOIN \"ClientVehiclePlan\" p ON p.\"userId\"=u.id WHERE lower(u.email)='cliente@gmail.com';"
```

**Esperado:** catálogo Nammi 900000 / Sky 1100000; tarifas `LANDING_*`; `cliente@gmail.com` con `LANDING_NAMMI_900K`, 900000 y plan 260. Tarifa `DEMO_NAMMI_50K` puede seguir existiendo pero el contrato del cliente ya no debe apuntar a ella.