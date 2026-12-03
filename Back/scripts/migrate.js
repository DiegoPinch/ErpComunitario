// Uso (solo MySQL local):
//   node scripts/migrate.js status --database=NOMBRE
//   node scripts/migrate.js up     --database=NOMBRE
//   node scripts/migrate.js baseline --database=NOMBRE --through=006_historical_debtors
// "baseline" marca migraciones como ya aplicadas SIN ejecutarlas (para una BD local que ya tiene la estructura).
const mysql = require('mysql2/promise');
const tools = require('./lib/migrationTools');

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);

async function main() {
  const command = process.argv[2];
  const database = arg('database');
  if (!['status', 'up', 'baseline'].includes(command) || !database) {
    throw new Error('Uso: node scripts/migrate.js <status|up|baseline> --database=NOMBRE_LOCAL');
  }
  tools.assertValidDbName(database);
  if (command === 'up') return tools.runPending(database);

  const db = await mysql.createConnection(tools.connectionSettings(database));
  try {
    await tools.ensureMigrationsTable(db);
    const done = await tools.appliedIds(db);
    const all = tools.listMigrations();
    if (command === 'status') {
      for (const m of all) console.log(`${done.has(m.id) ? '[aplicada] ' : '[PENDIENTE]'} ${m.id}`);
      return;
    }
    const through = arg('through');
    if (!through || !all.some(m => m.id === through)) throw new Error('Indique --through=<id de migración existente>');
    for (const m of all) {
      if (m.id > through || done.has(m.id)) continue;
      await db.query('INSERT INTO schema_migrations(id,note) VALUES (?,?)', [m.id, 'baseline (no ejecutada)']);
      console.log('Marcada como aplicada:', m.id);
    }
  } finally {
    await db.end();
  }
}

main().catch(e => { console.error(e.message); process.exitCode = 1; });

