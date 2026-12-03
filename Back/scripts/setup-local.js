// Levanta ERPAGUA en una PC nueva: crea BD LOCAL, aplica migraciones y carga usuarios/datos demo.
// Uso: npm run setup:local            (usa DB_NAME de .env, o erpagua_local si no existe)
//      npm run setup:local -- --database=mi_bd
// Seguridad: solo MySQL local, y SOLO crea una base nueva o vacía. Nunca toca una base con datos.
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const mysql = require('mysql2/promise');
const tools = require('./lib/migrationTools');

async function main() {
  const base = tools.connectionSettings(undefined); // falla si DB_HOST no es local
  const database = process.argv.find(a => a.startsWith('--database='))?.slice(11)
    || process.env.DB_NAME?.trim() || 'erpagua_local';
  tools.assertValidDbName(database);

  const server = await mysql.createConnection(base);
  try {
    const [[{ n }]] = await server.query(
      'SELECT COUNT(*) n FROM information_schema.tables WHERE table_schema=?', [database]);
    if (n > 0) {
      throw new Error(`BLOQUEADO: la base "${database}" ya tiene ${n} tabla(s). setup:local solo trabaja con una base nueva o vacía. ` +
        'Use otro nombre: npm run setup:local -- --database=otro_nombre');
    }
    await server.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci`);
  } finally {
    await server.end();
  }

  console.log(`Base local: ${database}`);
  await tools.runPending(database);

  console.log('-> Cargando usuarios y datos de demostración ...');
  const seed = spawnSync(process.execPath, [path.join(tools.BACK_DIR, 'scripts', 'seed_and_routines.js')], {
    cwd: tools.BACK_DIR, encoding: 'utf8',
    env: { ...process.env, DB_HOST: base.host, DB_PORT: String(base.port), DB_USER: base.user, DB_PASSWORD: base.password, DB_NAME: database }
  });
  if (seed.status !== 0 || /error/i.test(seed.stderr || '')) throw new Error(`Falló la carga demo:\n${seed.stdout}\n${seed.stderr}`);

  const db = await mysql.createConnection({ ...base, database });
  try {
    // Mismo respaldo que hace la migración de socios: período de servicio para cada socio activo.
    await db.query(`INSERT INTO user_service_periods(user_id,start_date,start_reason)
      SELECT user_id, registration_date, 'Carga demo' FROM users u WHERE status=TRUE
      AND NOT EXISTS(SELECT 1 FROM user_service_periods p WHERE p.user_id=u.user_id)`);
    await db.query('INSERT IGNORE INTO schema_migrations(id,note) VALUES (?,?)', ['seed_demo', 'datos de demostración']);
  } finally {
    await db.end();
  }

  console.log(`
Listo. Configure Back/.env con DB_NAME=${database} y ejecute:
  Back:  npm run dev
  Front: npm start   -> http://localhost:4200
Usuarios de prueba (contraseña: Admin1234*):  admin | tesorero | socio_demo`);
}

main().catch(e => { console.error(e.message); process.exitCode = 1; });

