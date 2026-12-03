# ERPAGUA

Sistema integral de gestión administrativa, operativa y contable para juntas de agua potable y riego. Permite administrar socios, medidores, lecturas mensuales, facturación, cobros consolidados, anticipos, convenios de pago, directiva, reuniones/asistencia, inventario, caja, reportes PDF y respaldos.

---

## Stack Tecnológico y Versiones

| Área | Tecnología | Versión exacta / declarada |
|---|---|---|
| **Runtime** | Node.js | `v22.16.0` (probado en este entorno; mínimo recomendado v20 LTS) |
| **Gestor de paquetes** | npm | `10.9.2` (`packageManager` en `Front/package.json`) |
| **Base de datos** | MySQL / TiDB | MySQL Server `9.6` en local (compatible con MySQL `8.0+` y TiDB Cloud) |
| **Backend (`Back/`)** | Express / `mysql2` | `express ^4.18.2`, `mysql2 ^3.15.0`, `jsonwebtoken ^9.0.3`, `bcrypt ^6.0.0`, `pdfkit ^0.17.2`, `nodemailer ^9.0.5`, `dotenv ^17.2.3`, `cors ^2.8.5`, `morgan ^1.10.1`, `nodemon ^3.1.10` |
| **Frontend (`Front/`)** | Angular / TypeScript | `@angular/core ~21.0.6`, `@angular/cli ~21.0.4`, `typescript ~5.9.2`, `rxjs ~7.8.0` |
| **UI y Gráficas (`Front/`)** | PrimeNG / Tailwind / Chart.js | `primeng ^21.0.2`, `@primeuix/themes ^2.0.2`, `primeicons ^7.0.0`, `tailwindcss ^4.1.12`, `chart.js ^4.5.1`, `ngx-extended-pdf-viewer ^29.0.1` |
| **Pruebas** | Node Test Runner / Vitest | `node --test` (Backend) / `vitest ^4.0.8` (Frontend) |
| **Despliegue Frontend** | Netlify | `netlify.toml` (base `Front`, publish `dist/Front/browser`) |

---

## Estructura del Repositorio

```text
ERPAGUA/
├── Back/                        # API REST en Node.js + Express
│   ├── src/
│   │   ├── config/db.js         # Pool MySQL/TiDB (SSL automático en hosts remotos)
│   │   ├── controllers/         # Controladores HTTP por módulo
│   │   ├── middlewares/auth.js  # Autenticación JWT y autorización por rol/cargo
│   │   ├── models/              # Acceso a datos y lógica transaccional
│   │   ├── routes/              # Definición de rutas /api/*
│   │   ├── scripts/             # Utilidades (ej. seed-admin.js)
│   │   ├── utils/               # Reglas contables, PDFs, validaciones de esquema
│   │   ├── app.js               # Configuración de Express y montaje de rutas
│   │   └── index.js             # Arranque del servidor y verificación de esquema
│   ├── scripts/                 # Migraciones, auditorías y scripts de verificación QA
│   ├── test/                    # Pruebas unitarias (node --test)
│   ├── docs/                    # Documentación funcional por módulo
│   ├── schema_clean.sql         # Esquema base limpio (tablas + procedimientos)
│   ├── .env.example             # Plantilla de variables de entorno
│   └── package.json
├── Front/                       # SPA en Angular 21
│   ├── src/
│   │   ├── app/
│   │   │   ├── core/            # Guards, interceptors, modelos y servicios HTTP
│   │   │   ├── features/        # Módulos funcionales (caja, facturas, lecturas, etc.)
│   │   │   ├── layout/          # Estructura principal (header, sidebar, footer)
│   │   │   └── shared/          # Componentes y utilidades compartidas
│   │   └── environments/        # Configuración de apiUrl (desarrollo/producción)
│   └── package.json
├── netlify.toml                 # Configuración de build y SPA redirects en Netlify
├── DESIGN.md                    # Arquitectura, modelo de datos y flujos críticos
└── README.md                    # Esta guía
```

---

## Requisitos Previos

- **Node.js `v22.16.0`** (o v20 LTS+) y **npm `10.9.2`**.
- **MySQL Server `9.6`** (o `8.0+`) / **TiDB** local para desarrollo y pruebas.

> [!IMPORTANT]
> **No conectes un entorno local contra la base de datos de producción.** El backend ejecuta validaciones de esquema al arrancar y los scripts de migración o QA deben apuntar siempre a una base de datos local o aislada.

---

## Cómo Ejecutar el Proyecto en Local (Paso a Paso)

### 1. Clonar el repositorio e instalar dependencias

```bash
# Backend
cd Back
npm install

# Frontend
cd ../Front
npm install
```

### 2. Configurar variables de entorno del Backend

Crea `Back/.env` a partir de la plantilla `Back/.env.example`:

```bash
# En PowerShell (Windows):
Copy-Item Back\.env.example Back\.env

# En Linux/macOS:
cp Back/.env.example Back/.env
```

Edita `Back/.env` con tus credenciales locales:
- `PORT`: puerto del API (por defecto `3000`).
- `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`: conexión a tu MySQL local (ej. `localhost`, `3306`, `erpagua_local`).
  - *Nota:* En `Back/src/config/db.js`, si `DB_HOST` es distinto de `localhost` o `127.0.0.1`, se activa SSL (`TLSv1.2`) y se usa `4000` como puerto por defecto si no se define `DB_PORT`.
- `JWT_SECRET` y `BACKUP_SECRET`: claves secretas para tokens JWT y cifrado de respaldos.
- `EMAIL_USER`, `EMAIL_PASS`, `EMAIL_DESTINO`: credenciales SMTP (opcional en desarrollo si no vas a enviar correos).

### 3. Crear la Base de Datos Local (un solo comando)

Con MySQL local corriendo y `Back/.env` con tus credenciales (`DB_HOST=localhost`):

```bash
cd Back
npm run setup:local                              # usa DB_NAME del .env (o erpagua_local)
npm run setup:local -- --database=mi_base_local  # o elige el nombre
```

Esto crea la base, aplica todas las migraciones (`Back/migrations/`) y carga datos de demostración (socios, medidores, tarifas, etc.). Usuarios de prueba (contraseña `Admin1234*`): `admin`, `tesorero`, `socio_demo`. Luego verifica que `DB_NAME` en `Back/.env` coincida con la base creada.

> [!IMPORTANT]
> **Protección de producción:** `setup:local` y `migrate` **solo** funcionan con `DB_HOST` local (`localhost`/`127.0.0.1`), y `setup:local` **solo** usa una base nueva o vacía; si la base ya tiene tablas, se detiene sin modificar nada.

### 4. Migraciones (cambios futuros de estructura)

Viven en `Back/migrations/` (`001_...`, `002_...`); el estado se guarda en la tabla `schema_migrations`.

```bash
cd Back
npm run migrate:status -- --database=mi_base_local   # ver aplicadas/pendientes
npm run migrate -- --database=mi_base_local          # aplicar pendientes
# Marcar como aplicadas (sin ejecutar) en una BD LOCAL que ya tenía la estructura:
node scripts/migrate.js baseline --database=mi_base_local --through=006_historical_debtors
```

Para un cambio nuevo crea `Back/migrations/007_descripcion.js` con `exports.up = async ({ db }) => { ... }` (aditivo e idempotente). Estas herramientas **no operan sobre producción**; allí los cambios se aplican manualmente con los scripts `run-*-migration.js` existentes, tras verificar. Detalles contables: `Back/ACCOUNTING_DEPLOYMENT.md`.

*(Revisa `Back/src/scripts/seed-admin.js` antes de ejecutarlo para verificar el usuario/contraseña que inserta).*

### 5. Configurar la URL del API en el Frontend

Verifica `Front/src/environments/environment.development.ts`:

```ts
export const environment = {
  production: false,
  apiUrl: 'http://localhost:3000/api'
};
```

Si cambias el puerto del backend, actualiza `apiUrl` en ese archivo (y en `Front/src/environments/environment.ts` para builds de producción).

### 6. Levantar Backend y Frontend

En una terminal (Backend):
```bash
cd Back
npm run dev    # con nodemon (o npm start para node src/index.js)
```
Si todo está correcto, verás en consola:
`Conexión y estructura contable verificadas`
`Servidor escuchando en puerto 3000`

En otra terminal (Frontend):
```bash
cd Front
npm start      # ejecuta ng serve en http://localhost:4200
```

Abre `http://localhost:4200` en el navegador. El portal público de consulta para socios está disponible en `http://localhost:4200/consulta`.

---

## Pruebas

### Backend (`node --test` + `supertest`)
```bash
cd Back
npm test               # ejecuta todas las pruebas de Back/test/
npm run test:coverage  # idem, con reporte de cobertura por archivo
```

- Las pruebas HTTP usan `supertest` sobre la app Express y **nunca se conectan a ninguna base de datos**: `Back/test/helpers/testApp.js` fuerza una BD inalcanzable antes de cargar la app, así que una prueba mal escrita falla en lugar de tocar datos reales (ni local ni producción).
- [moneyRoutesSecurity.test.js](Back/test/moneyRoutesSecurity.test.js) valida que todas las rutas de dinero (cobros, anticipos, caja, períodos contables) respondan `401` sin token/token falso/expirado y `403` al rol `user`, y que los respaldos sean solo `admin`.

### Frontend (Vitest vía `ng test`)
```bash
cd Front
npm test                # modo interactivo/watch
npm run test:coverage   # una sola corrida + cobertura (@vitest/coverage-v8)
```

### Regla obligatoria para todo cambio o función nueva
**Todo código nuevo o corrección en cualquier módulo** (no solo en zona roja/dinero) debe incluir sus pruebas en el mismo cambio y pasar `npm test` en `Back/` y `Front/` antes de hacer commit:
1. **Lógica pura / utilidades** (`Back/src/utils/`): prueba unitaria en `Back/test/*.test.js` cubriendo casos normales, bordes y errores (en zona roja de dinero: centavos, redondeo y montos límite).
2. **Rutas y controladores HTTP** (`Back/src/routes/` y `controllers/`): prueba con `supertest` verificando autenticación (`401`), permisos por rol (`403`) y validación de entrada (`400`); si maneja dinero, agregarla a `MONEY_ROUTES` en [moneyRoutesSecurity.test.js](Back/test/moneyRoutesSecurity.test.js).
3. **Servicios y componentes Angular** (`Front/src/app/`): archivo `*.spec.ts` junto al código usando `provideHttpClientTesting()` (sin llamadas reales a `localhost:3000`).
4. **Flujos con base de datos**: usar siempre una base local aislada (`npm run setup:local -- --database=...`), nunca producción.

---

## Despliegue

- **Frontend (Netlify):** Configurado en `netlify.toml` (`base = "Front"`, `command = "npm run build"`, `publish = "dist/Front/browser"`, con redirección SPA `/* -> /index.html`). Asegúrate de configurar `Front/src/environments/environment.ts` con la URL pública del backend antes de compilar.
- **Backend:** Ejecutar `npm start` (`node src/index.js`) con las variables de entorno configuradas en el servidor de destino.

---

## Documentación Adicional en el Repositorio

- [DESIGN.md](file:///DESIGN.md) — Arquitectura del sistema, módulos, modelo de datos y flujos clave.
- `Back/ACCOUNTING_DEPLOYMENT.md` — Guía de despliegue y verificación de migración contable.
- `Back/PORTAL_SOCIO.md` — Detalles del portal público de consulta de socios.
- `Back/REPORTES_FINANCIEROS.md` — Especificación de reportes financieros.
- `Back/ASISTENCIA_SEGURA.md` — Diseño de toma de asistencia segura.
- `Back/docs/` — Especificaciones funcionales (`anticipos-socios.md`, `asistencia-guardado-automatico.md`, `atrasos-asistencia.md`, `cobros-consolidados.md`, `retiro-reingreso.md`).

