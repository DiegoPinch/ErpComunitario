const path = require('node:path');
async function migrate(db) {
  const [columns] = await db.query(`SELECT TABLE_NAME,COLUMN_NAME,COLUMN_TYPE FROM information_schema.columns
    WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('meetings','fine_configurations','attendance')`);
  const attended=columns.find(c=>c.TABLE_NAME==='attendance' && c.COLUMN_NAME==='attended');
  if (!attended || !/^enum\('yes','no','justified'(,'late')?\)$/i.test(attended.COLUMN_TYPE)) {
    throw new Error('Tipo de asistencia desconocido; no se aplicó la migración');
  }
  for (const [table,column] of [['fine_configurations','late_amount'],['meetings','late_fine_amount']]) {
    if (!columns.some(c=>c.TABLE_NAME===table && c.COLUMN_NAME===column)) {
      await db.query(`ALTER TABLE ${table} ADD COLUMN ${column} DECIMAL(10,2) NOT NULL DEFAULT 1.00`);
    }
  }
  if (!attended.COLUMN_TYPE.includes("'late'")) {
    await db.query("ALTER TABLE attendance MODIFY COLUMN attended ENUM('yes','no','justified','late') NOT NULL");
  }
}
async function main() {
  require('dotenv').config({path:path.join(__dirname,'../.env'),quiet:true});
  const expected=process.argv.find(a=>a.startsWith('--database='))?.slice(11);
  if (!expected || !process.argv.includes('--apply')) throw new Error('Uso: node scripts/run-attendance-late-migration.js --database=NOMBRE --apply');
  const db=require('../src/config/db');
  try {
    const [[target]]=await db.query('SELECT DATABASE() name');
    if(target.name!==expected) throw new Error('Base de datos distinta de la indicada');
    const fingerprint=async()=>{
      const hash=require('node:crypto').createHash('sha256');
      for(const [table,key] of [['invoices','invoice_id'],['invoice_concept','id'],['payments','payment_id'],['attendance','attendance_id']]) {
        const [rows]=await db.query(`SELECT * FROM ${table} ORDER BY ${key}`);
        hash.update(JSON.stringify(rows));
      }
      return hash.digest('hex');
    };
    const before=await fingerprint();
    await migrate(db);
    if(await fingerprint()!==before) throw new Error('Los datos financieros cambiaron durante la migración; revise si hubo operaciones concurrentes.');
    console.log('Atrasos habilitados con tarifa inicial $1.00. No se modificaron asistencias, facturas ni pagos existentes.');
  } finally {await db.end();}
}
if(require.main===module) main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={migrate};
