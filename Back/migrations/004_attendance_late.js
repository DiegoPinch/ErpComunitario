// Atrasos de asistencia. schema_clean.sql define attendance.attended como VARCHAR(50), mientras que
// la base en uso lo tiene como ENUM; se normaliza antes (solo aplica a bases nuevas/locales).
const run = require('./_runScript');

exports.up = async ctx => {
  const [[col]] = await ctx.db.query(
    "SELECT COLUMN_TYPE FROM information_schema.columns WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='attendance' AND COLUMN_NAME='attended'");
  if (col && /^varchar/i.test(col.COLUMN_TYPE)) {
    const [[{ n }]] = await ctx.db.query("SELECT COUNT(*) n FROM attendance WHERE attended NOT IN ('yes','no','justified')");
    if (n > 0) throw new Error('attendance tiene valores fuera de yes/no/justified; revise antes de migrar.');
    await ctx.db.query("ALTER TABLE attendance MODIFY COLUMN attended ENUM('yes','no','justified') NOT NULL");
  }
  run(ctx, 'run-attendance-late-migration.js');
};
