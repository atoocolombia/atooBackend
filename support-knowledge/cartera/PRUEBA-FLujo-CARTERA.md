# Prueba del flujo completo — motor de cartera

Mismo **código** en staging y producción; **variables**, **BD** y **Wompi** separados.

## 0. Desplegar el código (obligatorio)

La cartera vive en la rama `feature/COP-motor-cartera-v1` hasta que la merges a `develop` (staging) y `main` (prod).

1. Merge PR backend + frontend (o push directo a `develop` / `main` según su flujo).
2. Railway **staging** y **production** redespliegan.
3. Verifica migraciones: logs deben mostrar `20261124140000_wallet_engine_v1` y `20261126160000_wallet_payments_fifo`.
4. Vercel: **Preview** en `develop` → staging.atoo.io · **Production** en `main` → www.atoo.io.

Comprobación rápida en cada entorno:

```http
GET https://TU-BACKEND/health
```

→ `"walletEngineV1": true` (si la variable está activa).

---

## Staging vs producción (resumen)

| | **Staging** | **Producción** |
|---|-------------|----------------|
| Front | https://staging.atoo.io | https://www.atoo.io |
| Railway | `APP_ENV=staging` | `APP_ENV=production` |
| Wompi | `WOMPI_TEST_*` + sandbox | `WOMPI_PUBLIC_KEY` + prod |
| Tarjetas | `4242 4242 4242 4242` | **Dinero real** |
| Seed demo | `SEED_WALLET_DEMO=true` OK | **No** (o solo piloto manual) |
| Conductor prueba | `cliente@gmail.com` | **Usuario piloto** con contrato creado |
| Webhook Wompi | URL backend **staging** | URL backend **prod** |

---

## 1. Variables Railway (backend staging)

```env
APP_ENV=staging
WALLET_ENGINE_V1=true
WALLET_CRON_ENABLED=true
SEED_WALLET_DEMO=true
WOMPI_TEST_PUBLIC_KEY=pub_test_...
WOMPI_TEST_INTEGRITY_SECRET=...
WOMPI_TEST_EVENTS_SECRET=...
CLIENT_ORIGIN=https://staging.atoo.io,http://localhost:5173
```

Vercel Preview (`develop`):

```env
VITE_API_URL=https://TU-BACKEND-STAGING.up.railway.app
VITE_APP_ENV=staging
```

Wompi sandbox → webhook:

`https://TU-BACKEND-STAGING.up.railway.app/webhooks/wompi`

## 2. Desplegar

1. Merge o deploy rama con cartera.
2. Railway ejecuta `prisma migrate deploy` + `seed.mjs` (si `SEED_WALLET_DEMO=true`, crea contrato demo).
3. Vercel redeploy Preview de `develop`.
4. `GET /health` → `walletEngineV1: true`.

## 3. Generar obligaciones (si el cron aún no corrió)

Como **analista** o con token admin, vía API o curl:

```bash
curl -X POST "$API/api/v1/admin/wallet/generate-invoices" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json"
```

Opcional fecha de referencia (simula “hoy”):

```json
{ "referenceDate": "2026-11-24T12:00:00.000Z" }
```

Respuesta esperada: `created: 1` (o más) para conductores con contrato activo.

## 4. Portal conductor

1. Login: **cliente@gmail.com** (contraseña del seed).
2. **Dashboard → Pagos** (`?view=payments`).
3. Debes ver **Cartera semanal**:
   - Placa DEMO-205
   - Saldo pendiente (ej. $50.000 o más semanas)
   - Lista de obligaciones por semana
4. **Abono parcial**: indica monto (ej. 25000) → **Pagar con Wompi**.
5. Tarjeta sandbox: `4242 4242 4242 4242`, vencimiento futuro, CVC 3 dígitos.
6. Tras volver del checkout, recarga Pagos; el saldo debe bajar y ver **abonos** con detalle FIFO.
7. **Pago total**: deja el campo vacío o igual al pendiente y paga de nuevo.

Importante: el historial solo se actualiza cuando el **webhook** confirma o el backend **concilia** con la API de Wompi (llave privada + `sandbox.wompi.co` en pruebas). Volver del navegador no basta.

### Cómo debe llegar un pago exitoso (sandbox)

```mermaid
sequenceDiagram
  participant U as Conductor
  participant F as staging.atoo.io
  participant B as Backend Railway
  participant W as Wompi sandbox

  U->>F: Paga con widget
  F->>W: Checkout (referencia única)
  W-->>U: APPROVED + redirect
  W->>B: POST /webhooks/wompi (transaction.updated)
  B->>B: Valida checksum (WOMPI_TEST_EVENTS_SECRET)
  B->>B: registerWalletPayment FIFO
  Note over B: Plan B si no hay webhook
  F->>B: GET account o POST /wallet/wompi/reconcile
  B->>W: GET sandbox.wompi.co/v1/transactions?reference=...
  B->>B: fulfill si APPROVED
```

Configuración mínima staging: webhook URL, `WOMPI_TEST_EVENTS_SECRET`, `WOMPI_TEST_PRIVATE_KEY`, `APP_ENV=staging`.

## 5. Registro manual (Cartera / analista)

1. Login analista.
2. Menú **Cartera semanal (FIFO)**.
3. Busca **cliente@gmail.com** o pega `userId`.
4. Registra transferencia por un monto ≤ saldo pendiente.
5. El conductor verá el abono en **Pagos** al refrescar.

API equivalente:

```http
POST /api/v1/admin/wallet/payments
{
  "userId": "<uuid del conductor>",
  "amountCop": 25000,
  "paymentMethod": "transferencia",
  "paymentReference": "PRUEBA-001"
}
```

## 6. Comprobaciones API (opcional)

```http
GET /api/v1/wallet/account
```

- `totalPendingCop` coherente con suma de `invoices[].pendingCop`
- `recentPayments[].allocations` muestra a qué semana se aplicó cada peso

```http
POST /api/v1/admin/wallet/sync-invoice-statuses
```

Tras pasar el vencimiento (viernes 23:55 Bogotá), obligaciones sin saldar → `OVERDUE`.

## 7. Checklist de fallos frecuentes

| Síntoma | Revisar |
|---------|---------|
| Pagos sigue vista antigua (cuota RTO) | Sin contrato: `SEED_WALLET_DEMO` o crear contrato manual |
| `walletEngineV1: false` | `WALLET_ENGINE_V1=true` en Railway |
| Wompi no aparece | `WOMPI_TEST_*` + `APP_ENV=staging` |
| Pago no en historial | Webhook URL en Wompi **sandbox** → backend staging; `WOMPI_TEST_EVENTS_SECRET` = `test_events_...` del panel; logs `Checksum de evento inválido`; opcional `WOMPI_TEST_PRIVATE_KEY` + POST `/api/v1/wallet/wompi/reconcile` |
| Solo “procesando” el último monto | Al abrir un nuevo checkout se anulan intents **PENDING** anteriores en pantalla; los pagos de $20k y $10k siguen válidos en Wompi si los completaste |
| CORS | `CLIENT_ORIGIN` incluye staging.atoo.io |
| Front llama prod | `VITE_API_URL` en Vercel Preview |

## 8. Producción — prueba controlada

### Variables Railway **production**

```env
APP_ENV=production
WALLET_ENGINE_V1=true
WALLET_CRON_ENABLED=true
# NO uses SEED_WALLET_DEMO en prod (evita contrato demo automático)
WOMPI_PUBLIC_KEY=pub_prod_...
WOMPI_INTEGRITY_SECRET=...
WOMPI_EVENTS_SECRET=...
CLIENT_ORIGIN=https://www.atoo.io,https://atoo.io
```

Vercel **Production** (`main`): no hace falta `VITE_API_URL` (el front llama al mismo origen / proxy).

Wompi **producción** → webhook:

`https://atoobackend-production.up.railway.app/webhooks/wompi`

(usa la URL exacta de tu servicio prod.)

### Piloto en prod (sin demo seed)

1. Elige **un conductor real** (o cuenta interna de prueba tuya).
2. Analista → **Cartera semanal** o API:
   - `POST /api/v1/admin/wallet/rates` — tarifa real (ej. Nammi $917.000).
   - `POST /api/v1/admin/wallet/contracts` — `userId`, placa, `vehicleRateId`.
   - `POST /api/v1/admin/wallet/generate-invoices` — primera obligación.
3. Conductor entra en **www.atoo.io → Pagos** → debe verse **Cartera semanal**.
4. **Wompi prod**: montos reales; prueba solo con monto mínimo acordado con Cartera.
5. Transferencia: analista registra en **Cartera semanal (FIFO)** y el conductor refresca.

### Qué NO mezclar

- Webhook de **sandbox** apuntando al backend **prod** (no concilia).
- `pub_test_` con `APP_ENV=production`.
- Activar cartera en prod **sin** migraciones en la BD de prod.

---

## 9. Flujo local (rápido)

```bash
# backend
export WALLET_ENGINE_V1=true SEED_WALLET_DEMO=true
npm run db:migrate
npm run db:seed
npm run dev

# otro terminal frontend
npm run dev
```

Luego pasos 3–5 con `localhost:5173` y Wompi sandbox.