# Motor de cartera ATOO — RFC funcional y técnico

**Estado:** borrador para implementación (prod + staging)  
**Última actualización:** 2026-11-24  
**Stack objetivo:** Express + Prisma + PostgreSQL (existente), React/Vite (existente)

## Objetivo

Una **única fuente de verdad** para obligaciones, pagos, saldos y acciones administrativas. El Excel deja de ser la cartera operativa; puede usarse solo para **migración inicial** de conductores, tarifas y saldos históricos.

## Decisiones confirmadas (Gerencia / reunión)

| Tema | Regla |
|------|--------|
| **Vencimiento semanal** | Viernes **11:55 p. m.** (hora Colombia) de la semana de pago |
| **Abonos parciales** | Se aplican **FIFO** a la obligación más antigua primero (`payment_allocations`) |
| **Cargos extraordinarios y apagados** | Requieren **aprobación de Gerencia** antes de afectar facturación o ejecutar acción |
| **Confirmación Wompi** | Solo vía **webhook** en backend; nunca por retorno del navegador |
| **Saldo** | **Calculado** (obligaciones − aplicaciones de pago); no campo editable |

## Calendario de negocio (implementación)

| Concepto | Regla técnica |
|----------|----------------|
| Semana de servicio | Lunes 00:00 → domingo 23:59:59 (America/Bogota) |
| Generación de obligación | Lunes siguiente al cierre de servicio (job programado) |
| Ventana de pago | Lunes–viernes de la semana siguiente |
| Cierre / mora | Domingo 23:59:59: obligaciones no saldadas al 100 % pasan a **vencidas** |
| Recordatorios | Lunes post-cierre: recordatorios y avisos extemporáneos |

**Semana “pagada”:** la obligación quedó en saldo **0** antes del vencimiento (viernes 23:55). Un abono parcial **no** cuenta como semana pagada para reglas de “dos semanas vencidas”.

**Dos semanas vencidas:** dos **obligaciones semanales** distintas en estado `OVERDUE` con saldo pendiente > 0 (no equivalencia solo por monto acumulado en una sola factura).

## Qué ya existe en atoo (reutilizar / extender)

| Hoy | Uso actual | Evolución |
|-----|------------|-----------|
| `User` + `UserType` | Portal cliente, analista, admin | Añadir roles/permisos de cartera (`CARTERA`, `ADMINISTRATION`, `MANAGEMENT`) |
| `ClientVehiclePlan` | Cuota fija RTO / entrega | Origen del **contrato activo**; migrar a `FleetContract` + tarifa por vigencia |
| `ClientPayment` | Pagos manuales + Wompi (1 fila = 1 monto) | Pasa a `WalletPayment` + `payment_allocations` |
| `WompiPaymentIntent` | Monto fijo 1 cuota / depósito | Extender: monto variable ≤ saldo pendiente + `allocation_policy: FIFO` |
| `ClientBillingPeriod` / `ClientBillingExtra` | Cuenta de cobro **mensual** con JSON | Convive hasta migrar; nuevo motor es **semanal** (`billing_periods` + `invoices`) |
| `clientPaymentSummary` | Progreso simplificado | Reemplazar lectura por **API de cartera** (`GET /api/v1/wallet/account`) |
| Analista: registro de pagos | Excel paralelo | Misma UI apunta al motor + conciliación |
| WhatsApp / notificaciones | Soporte, handoff | Motor de plantillas alimentado por estados de cartera |
| GPS / reportes SECOM | Telemetría | Entrada a `odometer_readings` → cargo sobrecuota (confirmación admin) |

**No copiar** columnas tipo “cuota 1…cuota N” del Excel.

## Módulos del motor (backend)

```
Configuración → Facturación → Cartera → Pagos → Notificaciones → Acciones admin → Informes
```

1. **Configuración:** conductores (enlazados a `User`), vehículos, contratos, `vehicle_rates` con vigencia.
2. **Facturación:** job lunes — crea `Invoice` + `InvoiceItem` por semana de servicio y cuotas de `charge_installments`.
3. **Cartera:** estados de obligación, mora, saldo calculado, score (indicador, no auto-apagado).
4. **Pagos:** Wompi + manual (Cartera); `fulfill` crea pago y **allocations FIFO**.
5. **Cargos adicionales:** workflow solicitado → aprobado Gerencia → amortización en N cuotas.
6. **Exenciones / mantenimiento:** días sin canon según política (pendiente detalle prorrateo).
7. **Administración:** alertas 2 semanas, suspensiones **solo** tras autorización registrada.
8. **Informes:** dashboard Gerencia / exportes semanales.

## Modelo de datos (Prisma — núcleo fase 1–3)

Nuevas entidades principales (nombres sugeridos en código):

- `VehicleRate` — tipo vehículo, canon semanal, km incluidos, tarifa km, `validFrom`
- `FleetContract` — `userId`, vehículo/placa, `vehicleRateId`, fechas, semanas exentas totales/usadas
- `BillingPeriod` — semana calendario (única por fechas)
- `WalletInvoice` — obligación por conductor + período (`status`: OPEN, PARTIAL, PAID, OVERDUE, VOID)
- `WalletInvoiceLine` — canon, sobrecuota, accesorio, etc.
- `WalletAdditionalCharge` + `WalletChargeInstallment` — cargos y amortización
- `WalletPayment` — reemplazo lógico de `ClientPayment` para cartera (migración gradual)
- `WompiPaymentTransaction` — enlace intent ↔ transacción Wompi (puede extender `WompiPaymentIntent`)
- `WalletPaymentAllocation` — `paymentId`, `invoiceId` o `installmentId`, `amountCop`
- `WalletExemptionRequest`, `WalletMaintenanceWindow`
- `WalletOdometerReading` — pendiente confirmación
- `WalletNotification` — cola / historial (o extender `UserNotification` con tipo)
- `WalletAdministrativeAction` — alerta, suspensión programada, apagado autorizado, auditoría

Relación clave: **N pagos ↔ N obligaciones** vía `WalletPaymentAllocation`.

### Ejemplo FIFO (regla confirmada)

Debe: Semana A $917.000 + Semana B $917.000. Pago $1.000.000:

| Obligación | Aplicado | Pendiente |
|------------|----------|-----------|
| Semana A | $917.000 | $0 |
| Semana B | $83.000 | $834.000 |

## API (borrador)

| Método | Ruta | Quién |
|--------|------|--------|
| GET | `/api/v1/wallet/account` | Conductor — estado de cuenta calculado |
| GET | `/api/v1/wallet/invoices` | Conductor / internos |
| POST | `/api/v1/wallet/payments/wompi/session` | Conductor — `amountCop` opcional (total o parcial) |
| POST | `/webhooks/wompi` | Wompi — ya existe; extender fulfill + allocations |
| POST | `/api/v1/cartera/payments` | Cartera — pago manual |
| POST | `/api/v1/cartera/payments/:id/allocate` | Cartera — reasignar (auditado, excepcional) |
| CRUD | `/api/v1/admin/fleet/*` | Administración |
| POST | `/api/v1/management/approvals/*` | Gerencia |
| GET | `/api/v1/reports/wallet/weekly` | Gerencia / Cartera |

**Regla:** el frontend **no** calcula mora ni saldo definitivo.

## Jobs programados (Railway / worker)

| Job | Cron (Bogotá) | Entorno |
|-----|----------------|---------|
| `generateWeeklyInvoices` | Lun 06:00 | staging + prod (BD separadas) |
| `closeOverdueInvoices` | Dom 23:59 | idem |
| `sendPaymentReminders` | Lun 08:00 | idem |
| `evaluateTwoWeekOverdue` | Diario 07:00 | idem — crea alerta, **no** apaga solo |
| `weeklyManagementReport` | Lun 09:00 | prod (opcional en staging con flag) |

Staging: mismos jobs con `APP_ENV=staging` y datos de prueba; no enviar WhatsApp real salvo lista blanca.

## Frontend (fases)

**Portal conductor (evolución de Pagos):** saldo total, desglose semanal, pagar total/parcial Wompi, historial, solicitudes exención/mantenimiento.

**Panel interno (nuevo menú / ampliar analista-admin):** Dashboard, Conductores, Facturación, Cartera, Pagos, Kilometraje, Exenciones, Notificaciones, Gestión administrativa, Informes, Configuración.

## Plan de implementación (alineado prod + dev)

| Fase | Entregable | Notas |
|------|------------|--------|
| **0** | Este RFC + ER Prisma en repo | Decisiones cerradas arriba |
| **1** | Migración: rates, contracts, billing_periods, invoices | Seed desde Excel (script one-off) |
| **2** | Job facturación semanal + API `wallet/account` | Sustituye lectura “progreso” para conductores con entrega |
| **3** | `WalletPayment` + allocations FIFO + registro manual Cartera | Convivencia con `ClientPayment` (dual-write temporal) |
| **4** | Wompi monto variable + fulfill → allocations | staging primero |
| **5** | Portal conductor v2 | staging.atoo.io |
| **6** | Plantillas WhatsApp / email desde estados | |
| **7** | Cargos, exenciones, mantenimiento + aprobación Gerencia | |
| **8** | Alertas 2 semanas + workflow apagado (sin auto-ejecución) | Integración telemetría después |
| **9** | Dashboard, score, exportes | |

**Prod y dev:** mismo código en `main`/`develop`; variables y BD separadas (ya existe patrón Railway staging + Vercel Preview).

## Pendientes de negocio (no bloquean fase 1, sí fase 7)

- Prorrateo exacto días de mantenimiento (día completo vs proporcional al canon).
- Reglas detalladas de las 4 semanas exentas (indivisibles vs parciales).
- Prioridad entre **cargos en amortización** y **canon semanal** en FIFO (recomendación: canon semanal primero, luego installments por `dueAt`).

## Migración desde Excel

1. Importar maestro: conductor, placa, tipo, tarifa, fecha inicio.
2. Generar obligaciones abiertas históricas **solo** con evidencia acordada con Cartera.
3. Importar pagos como `WalletPayment` + allocations manuales auditadas.
4. Reconciliar saldo calculado vs Excel; diferencias en reporte de cierre de migración.

## Estado de desarrollo

| Sprint | Entregado |
|--------|-----------|
| **1** | Modelos cartera, facturación semanal, `GET /wallet/account`, admin tarifas/contratos |
| **2** | `WalletPayment`, `WalletPaymentAllocation` FIFO, registro manual, Wompi abono parcial/total, sync mora |

### API cartera (v2)

| Método | Ruta |
|--------|------|
| GET | `/api/v1/wallet/account` |
| POST | `/api/v1/wallet/wompi/session` — body opcional `amountCop` |
| POST | `/api/v1/admin/wallet/payments` — registro Cartera |
| GET | `/api/v1/admin/wallet/payments?userId=` |
| POST | `/api/v1/admin/wallet/sync-invoice-statuses` |

---

*Documento derivado del diseño de reunión + estado del repositorio atooBackend/atooFrontend.*