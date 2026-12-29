# Copia de base de datos: staging → producción (Railway)

Runbook operativo. **Dos plugins Postgres separados** (staging no se elimina; prod se sobrescribe). Solo usar si prod no tiene datos reales de clientes y staging está confirmado como datos de prueba.

## Consulta de conteos en staging (sin PII)

Ejecutar en el Postgres **staging** (Railway → plugin → Query / `psql`):

```sql
SELECT 'User' AS tabla, COUNT(*)::bigint AS filas FROM "User"
UNION ALL SELECT 'Document', COUNT(*) FROM "Document"
UNION ALL SELECT 'Application', COUNT(*) FROM "Application"
UNION ALL SELECT 'ClientVehiclePlan', COUNT(*) FROM "ClientVehiclePlan"
UNION ALL SELECT 'ClientPayment', COUNT(*) FROM "ClientPayment"
UNION ALL SELECT 'SupportChatSession', COUNT(*) FROM "SupportChatSession"
UNION ALL SELECT 'CatalogVehicle', COUNT(*) FROM "CatalogVehicle"
UNION ALL SELECT '_prisma_migrations', COUNT(*) FROM "_prisma_migrations"
ORDER BY tabla;
```

Últimas migraciones registradas (solo nombres):

```sql
SELECT migration_name, finished_at
FROM "_prisma_migrations"
ORDER BY finished_at DESC NULLS LAST
LIMIT 8;
```

## Variables locales (no commitear)

Obtener `DATABASE_URL` en Railway → cada plugin Postgres → **Connect** (staging y production por separado).

```bash
export STAGING_DATABASE_URL='postgresql://USER:PASS@HOST:PORT/railway?sslmode=require'
export PROD_DATABASE_URL='postgresql://USER:PASS@HOST:PORT/railway?sslmode=require'
TS=$(date +%Y%m%d-%H%M)
```

Requisito: cliente PostgreSQL 15+ (`pg_dump` / `pg_restore`). Si la URL no trae `sslmode=require`, añadirlo.

## 1. Respaldos obligatorios

```bash
pg_dump "$PROD_DATABASE_URL" \
  --format=custom \
  --no-owner \
  --no-acl \
  -f "prod-backup-${TS}.dump"

pg_dump "$STAGING_DATABASE_URL" \
  --format=custom \
  --no-owner \
  --no-acl \
  -f "staging-source-${TS}.dump"
```

Además: snapshot/backup del plugin **Postgres production** en el panel Railway.

## 2. Parar escritores en prod

Railway → servicio **backend production** → detener / scale 0 temporalmente.

## 3. Restaurar staging → prod

```bash
pg_restore -d "$PROD_DATABASE_URL" \
  --clean \
  --if-exists \
  --no-owner \
  --no-acl \
  --single-transaction \
  "staging-source-${TS}.dump"
```

Si falla `--single-transaction`, repetir sin esa flag y revisar el error.

Alternativa (esquema casi vacío en prod):

```sql
DROP SCHEMA public CASCADE;
CREATE SCHEMA public;
GRANT ALL ON SCHEMA public TO CURRENT_USER;
GRANT ALL ON SCHEMA public TO public;
```

Luego:

```bash
pg_restore -d "$PROD_DATABASE_URL" \
  --no-owner \
  --no-acl \
  "staging-source-${TS}.dump"
```

## 4. Verificar prod (misma consulta de conteos)

Los números deben coincidir con staging. `_prisma_migrations` debe listar decenas de migraciones, no solo `init`.

## 5. Migraciones vs código

One-off en contenedor **backend production** (o `railway run` en carpeta backend):

```bash
npx prisma migrate status
npx prisma migrate deploy
```

El dump incluye `_prisma_migrations` de staging; `deploy` aplica solo lo pendiente respecto al código desplegado.

## 6. Arranque sin seed (importante)

`package.json` define:

`start` = `prisma migrate deploy && node prisma/seed.mjs && node dist/server.js`

El seed **restablece contraseñas** de cuentas demo (`cliente@gmail.com`, etc.) y hace upsert de catálogo/talleres.

**Start Command temporal en Railway (production):**

```bash
npx prisma migrate deploy && node dist/server.js
```

No usar `npm start` hasta decidir si se quiere ejecutar seed en prod.

## 7. Archivos subidos (`uploads/`)

La BD referencia `storedPath` bajo `UPLOAD_DIR` (default `uploads/`). Copiar el volumen/directorio `uploads/` del backend **staging** al backend **production** si hace falta documentos/selfies; el catálogo con `publicUrl` estático puede funcionar sin eso.

## 8. Qué no copiar del env de staging

Mantener en prod: `APP_ENV=production`, `JWT_SECRET` de prod, claves **Wompi producción**, `CLIENT_ORIGIN` de www.atoo.io. Solo se clona **Postgres**.

## 9. Pruebas

- `GET https://atoobackend-production.up.railway.app/api/v1/landing/content` → 200  
- Login con cuenta de prueba conocida en staging → no 503  
- Luego www.atoo.io

---

Última revisión: incidente prod con solo `Vehicle` + `_prisma_migrations`; staging API operativo (catálogo, auth).