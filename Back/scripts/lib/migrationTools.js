// Utilidades compartidas por migrate.js y setup-local.js.
// SEGURIDAD: estas herramientas SOLO operan sobre MySQL local (localhost/127.0.0.1).
// Nunca se conectan a bases remotas (producción) aunque el .env las apunte.
const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');

const BACK_DIR = path.join(__dirname, '../..');
const MIGRATIONS_DIR = path.join(BACK_DIR, 'migrations');
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1'];

function loadEnv() {
  require('dotenv').config({ path: path.join(BACK_DIR, '.env'), quiet: true });
}

function connectionSettings(databaseOverride) {
  loadEnv();
  const host = (process.env.DB_HOST || 'localhost').trim();
  if (!LOCAL_HOSTS.includes(host)) {
    throw new Error(
      `BLOQUEADO: DB_HOST="${host}" no es local. Estas herramientas solo funcionan en MySQL local ` +
      '(localhost/127.0.0.1) para proteger la base de producción. Use un .env local.');
  }
  return {
    host,
    user: (process.env.DB_USER || 'root').trim(),
    password: process.env.DB_PASSWORD ? process.env.DB_PASSWORD.trim() : '',
    port: Number(process.env.DB_PORT) || 3306,
    database: databaseOverride,
    multipleStatements: false
  };
}

function assertValidDbName(name) {
  if (!/^[A-Za-z0-9_]{1,64}$/.test(name || '')) {
    throw new Error('Nombre de base inválido: use solo letras, números y guion bajo.');
  }
}

// Divide SQL con soporte para DELIMITER (procedimientos almacenados).
function splitSql(source) {
  let delimiter = ';';
  let pending = '';
  const statements = [];
  for (const line of source.split(/\r?\n/)) {
    if (/^\s*--/.test(line) || !line.trim()) continue;
    const command = /^\s*DELIMITER\s+(\S+)\s*$/i.exec(line);
    if (command) {
      if (pending.trim()) throw new Error('SQL incompleto antes de DELIMITER');
      delimiter = command[1];
      continue;
    }
    pending += line + '\n';
    if (pending.trimEnd().endsWith(delimiter)) {
      statements.push(pending.trimEnd().slice(0, -delimiter.length));
      pending = '';
    }
  }
  if (pending.trim()) throw new Error('SQL incompleto al final del archivo');
  return statements.filter(s => s.trim());
}

async function runSqlFile(db, file) {
  const statements = splitSql(fs.readFileSync(file, 'utf8'));
  for (const sql of statements) await db.query(sql);
  return statements.length;
}

function listMigrations() {
  return fs.readdirSync(MIGRATIONS_DIR)
    .filter(f => /^\d{3}_.+\.js$/.test(f))
    .sort()
    .map(f => ({ id: f.replace(/\.js$/, ''), file: path.join(MIGRATIONS_DIR, f) }));
}

async function ensureMigrationsTable(db) {
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    id VARCHAR(100) NOT NULL PRIMARY KEY,
    applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    note VARCHAR(255) DEFAULT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

async function appliedIds(db) {
  const [rows] = await db.query('SELECT id FROM schema_migrations');
  return new Set(rows.map(r => r.id));
}

async function runPending(databaseName, log = console.log) {
  assertValidDbName(databaseName);
  const db = await mysql.createConnection(connectionSettings(databaseName));
  try {
    await ensureMigrationsTable(db);
    const done = await appliedIds(db);
    let count = 0;
    for (const m of listMigrations()) {
      if (done.has(m.id)) continue;
      log(`-> Aplicando ${m.id} ...`);
      await require(m.file).up({ db, database: databaseName, backDir: BACK_DIR, settings: connectionSettings(databaseName) });
      await db.query('INSERT INTO schema_migrations(id) VALUES (?)', [m.id]);
      count++;
    }
    log(count ? `OK: ${count} migración(es) aplicada(s).` : 'Sin migraciones pendientes.');
    return count;
  } finally {
    await db.end();
  }
}

module.exports = {
  BACK_DIR, LOCAL_HOSTS, connectionSettings, assertValidDbName, splitSql, runSqlFile,
  listMigrations, ensureMigrationsTable, appliedIds, runPending
};

