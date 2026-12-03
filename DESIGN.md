# Documento de Diseño — ERPAGUA

Este documento describe la arquitectura técnica, el modelo de datos, la seguridad, los módulos y los flujos críticos del sistema **ERPAGUA**.

---

## 1. Visión General de la Arquitectura

ERPAGUA sigue una arquitectura cliente-servidor desacoplada:

```text
┌───────────────────────────┐        HTTPS / JSON + JWT        ┌─────────────────────────────┐
│   Frontend (Angular 21)   │ ───────────────────────────────► │  Backend (Node.js/Express)  │
│  PrimeNG + Tailwind CSS   │ ◄─────────────────────────────── │  Controllers/Models/Utils   │
└───────────────────────────┘        PDFs (blob / stream)      └──────────────┬──────────────┘
                                                                              │ mysql2/promise
                                                                              ▼
                                                               ┌─────────────────────────────┐
                                                               │     MySQL 8+ / TiDB         │
                                                               │  Tablas + Stored Procedures │
                                                               └─────────────────────────────┘
```

### Principios de Diseño Clave
1. **Integridad de Esquema al Arranque (`Back/src/index.js` + `Back/src/utils/databaseSchema.js`):**
   Antes de abrir el puerto HTTP, el backend verifica mediante `information_schema` y `SHOW CREATE PROCEDURE` que la base de datos tenga aplicadas todas las migraciones críticas:
   - `assertAccountingSchema`: tablas de cobros consolidados, bitácora financiera, lock contable y cierre de períodos.
   - `assertMembershipSchema`: períodos de servicio (`user_service_periods`), `opening_reading` y rutinas con protección `membership_lifecycle_v1`.
   - `assertAttendanceLateSchema`: soporte de atrasos en reuniones y multas.
   - `assertAdvancesSchema`: anticipos de socios (`member_advances` y sus ítems).
   - `assertHistoricalDebtorsSchema`: soporte de deudores históricos (`users.is_historical_debtor`, `national_id` nullable y `historical_debt_requests`).
2. **Atomicidad e Idempotencia Contable:**
   Los cobros consolidados y movimientos financieros utilizan transacciones SQL, bloqueo contable (`accounting_ledger_lock`), llaves de idempotencia (`idempotency_key`) y registro en `financial_audit_log`.
3. **Lógica de Facturación en Base de Datos y Backend:**
   El cálculo de consumo, exceso y totales de factura se apoya en procedimientos almacenados (`sp_record_reading_and_invoice`, `sp_update_invoice_total`, `sp_apply_global_concept`, `sp_recalculate_concept_impact`) complementados por utilidades en `Back/src/utils/`.

---

## 2. Seguridad, Autenticación y Roles

Definido en `Back/src/middlewares/auth.js`:

- **Rutas Públicas:**
  - `/api/auth` — Inicio de sesión y emisión de JWT.
  - `/api/portal` — Portal público de consulta para socios (ruta frontend `/consulta`).
- **Rutas Protegidas:**
  - Todas las demás rutas `/api/*` pasan por `authenticateToken`, que valida el JWT enviado en `Authorization: Bearer <token>` (o `Authentication`, o `?token=` para descarga directa de PDFs).
  - El payload del JWT contiene: `id`, `user_id`, `username`, `role`, `board_role`.
- **Autorización Granular:**
  - `authorize(roles)`: valida el rol técnico en `system_users` (`admin` tiene acceso total).
  - `authorizeBoard(boardRoles)`: valida el cargo en la directiva (`board_members`), otorgando acceso total a `admin` y `Presidente`.

---

## 3. Módulos del Sistema

### 3.1 Backend (`Back/src/app.js`)

| Prefijo API | Responsabilidad |
|---|---|
| `/api/auth` | Login y autenticación JWT |
| `/api/portal` | Consulta pública de estado de cuenta de socios |
| `/api/users` | Gestión de socios, retiro/reingreso y deudores históricos |
| `/api/meters`, `/api/meter-history` | Medidores, asignaciones e historial por socio |
| `/api/readings` | Registro y consulta de lecturas mensuales |
| `/api/rates` | Tarifas de consumo y riego (rango base y exceso) |
| `/api/invoices`, `/api/additional-concepts`, `/api/invoice-concepts` | Facturas, rubros adicionales globales/individuales y detalle |
| `/api/payments` | Cobros consolidados, cotización, anulación y recibos PDF |
| `/api/advances` | Anticipos de socios y aplicación a facturas/conceptos |
| `/api/payment-agreements` | Convenios de pago |
| `/api/meetings`, `/api/attendance`, `/api/fine-configurations` | Reuniones/mingas, toma de asistencia (presente, falta, atraso) y multas |
| `/api/board-members`, `/api/administrations` | Directiva y períodos administrativos |
| `/api/system-users` | Cuentas de acceso y roles del sistema |
| `/api/dashboard`, `/api/reports` | Indicadores, reportes generales, diarios e integrales (PDF) |
| `/api/financial`, `/api/expense-categories`, `/api/other-incomes`, `/api/bank-accounts`, `/api/accounting-periods` | Caja, egresos, ingresos extraordinarios, cuentas bancarias, arqueo/cortes y cierre de períodos contables |
| `/api/inventory` | Inventario y kárdex de movimientos |
| `/api/backup` | Generación, cifrado y envío de respaldos |

### 3.2 Frontend (`Front/src/app/app.routes.ts`)

- **Público:** `/` (login), `/consulta` (portal de socios).
- **Layout Protegido (`/layout`, protegido por `authGuard`):**
  - `dashboard`
  - **Socios y Medidores:** `usuarios`, `usuarios-retirados`, `convenios`, `medidores`, `asignar-medidores`
  - **Lecturas y Facturación:** `ingreso-lecturas`, `facturas`, `rubros-adicionales`
  - **Tesorería y Caja:** `registro-egresos`, `estado-caja`, `cortes-caja`, `ingresos-extra`, `anticipos`, `cuentas-bancarias`
  - **Directiva y Reuniones:** `directiva`, `directiva/nueva`, `directiva/:id`, `reuniones`, `reuniones/asistencia/:id` (con guard `canDeactivate`)
  - **Configuración y Administración:** `tarifas`, `configuracion/multas`, `categorias-egresos`, `configuracion/usuarios-sistema`, `inventario`, `inventario/kardex/:id`, `respaldos`
  - **Reportes:** `reportes`, `reportes-financieros`

---

## 4. Modelo de Datos y Procedimientos Almacenados

### Tablas Base (`Back/schema_clean.sql`)
- **Socios y Medidores:** `users`, `meters`, `meter_history`, `rates`, `readings`
- **Facturación y Cobros:** `invoices`, `additional_concepts`, `invoice_concept`, `payments`, `debt_payments`, `payment_agreements`
- **Asambleas y Directiva:** `meetings`, `attendance`, `fine_configurations`, `board_members`, `administrations`
- **Finanzas y Contabilidad:** `expense_categories`, `expenses`, `income_categories`, `other_incomes`, `bank_accounts`, `accounting_periods`
- **Inventario y Sistema:** `inventory_items`, `inventory_movements`, `system_users`

### Extensiones por Migración (`Back/src/utils/databaseSchema.js`)
- **Integridad Contable:** `payment_collections`, `financial_audit_log`, `accounting_ledger_lock`, columnas de anulación (`status`, `voided_at`, `voided_by`, `void_reason`) en movimientos y `snapshot_json` / `integrity_hash` en `accounting_periods`.
- **Ciclo de Vida de Socios:** `user_service_periods`, `meter_history.opening_reading`.
- **Atrasos:** `meetings.late_fine_amount`, `fine_configurations.late_amount`, estado `'late'` en `attendance.attended`.
- **Anticipos:** `member_advances`, `advance_invoice_items`, `advance_concept_items`, `advance_entry_id` en `other_incomes` y `expenses`.
- **Deudores Históricos:** `users.is_historical_debtor`, `users.national_id` nullable, `historical_debt_requests`.

### Procedimientos Almacenados
- `sp_record_reading_and_invoice`: registra/actualiza lectura y genera o actualiza la factura de agua del mes.
- `sp_update_invoice_total`: recalcula el total de una factura a partir de lecturas y conceptos.
- `sp_apply_global_concept`: aplica un rubro adicional global a los socios activos.
- `sp_recalculate_concept_impact`: recalcula el impacto de cambios en un concepto adicional.

---

## 5. Flujos Críticos de Negocio

1. **Lecturas y Facturación Mensual:**
   - Las lecturas se validan contra el período de servicio activo del socio (`user_service_periods`) y el historial de medidores (`meter_history`).
   - El SP `sp_record_reading_and_invoice` garantiza que reintentar el guardado del mismo mes actualice la lectura/factura existente sin duplicar facturas.
2. **Cobros Consolidados (`Back/src/utils/collectionReadings.js` + `paymentsModel.js`):**
   - Antes de cotizar o cobrar facturas de agua, `assertCollectionReadings` verifica que cada factura tenga registradas las lecturas de todos los medidores asignados vigentes al cierre de ese mes (`assignment_date <= LAST_DAY(mes)` y `removal_date > LAST_DAY(mes)` o asignación activa sin fecha de retiro).
   - Un medidor retirado antes o durante el mes no bloquea la factura de su reemplazo al cierre de mes, y las asignaciones actuales no bloquean deudas históricas de meses anteriores.
   - El cobro usa `idempotency_key` para que reintentos por fallos de red devuelvan el recibo original sin cobrar dos veces.
3. **Cierre de Períodos Contables:**
   - Los períodos cerrados almacenan `previous_balance`, `snapshot_json` e `integrity_hash` en `accounting_periods`, impidiendo modificaciones retroactivas en períodos bloqueados (`Back/src/utils/periodLock.js`).
4. **Respaldos:**
   - El módulo `/api/backup` genera respaldos de la base de datos protegidos con `BACKUP_SECRET` (y utilidades de descifrado en `Back/scripts/decryptBackup.js`).

