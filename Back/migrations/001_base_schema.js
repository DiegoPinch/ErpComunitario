// Esquema base (tablas y procedimientos originales). Contiene DROP TABLE: solo se ejecuta en BD vacía.
const path = require('node:path');
const { runSqlFile } = require('../scripts/lib/migrationTools');

exports.up = async ({ db, database, backDir }) => {
  const [[{ n }]] = await db.query(
    "SELECT COUNT(*) n FROM information_schema.tables WHERE table_schema=? AND table_name<>'schema_migrations'", [database]);
  if (n > 0) throw new Error('La base ya contiene tablas; la migración base solo corre en una base vacía.');
  await runSqlFile(db, path.join(backDir, 'schema_clean.sql'));
};

