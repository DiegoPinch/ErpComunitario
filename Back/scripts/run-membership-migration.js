const fs=require('node:fs');
const path=require('node:path');

async function migrate(db,backupFile) {
  const routines={};
  for(const name of ['sp_record_reading_and_invoice','sp_apply_global_concept']) {
    const [[r]]=await db.query('SHOW CREATE PROCEDURE '+name);
    routines[name]=r['Create Procedure'];
  }
  if(backupFile && !fs.existsSync(backupFile)) {fs.mkdirSync(path.dirname(backupFile),{recursive:true});fs.writeFileSync(backupFile,JSON.stringify(routines,null,2));}
  // Validate patches before applying DDL. Existing financial records are not rewritten.
  const updated={...routines};
  if(!updated.sp_record_reading_and_invoice.includes('membership_lifecycle_v1')) {
    let sql=updated.sp_record_reading_and_invoice;
    const anchor=/SET v_consumption\s*=\s*p_current_reading\s*-\s*v_prev_reading\s*;/i;
    if(!anchor.test(sql)) throw new Error('Procedimiento de lecturas desconocido; no se aplicó la migración.');
    sql=sql.replace(anchor,`/* membership_lifecycle_v1 */
      IF NOT EXISTS(SELECT 1 FROM users WHERE user_id=p_user_id AND status=TRUE) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Socio retirado: no se permiten lecturas nuevas';
      END IF;
      IF NOT EXISTS(SELECT 1 FROM user_service_periods WHERE user_id=p_user_id
        AND start_date<=LAST_DAY(CONCAT(p_billing_month,'-01')) AND (end_date IS NULL OR end_date>=CONCAT(p_billing_month,'-01'))) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='El socio no tenía servicio en el mes indicado';
      END IF;
      IF NOT EXISTS(SELECT 1 FROM meter_history mh JOIN meters m ON m.meter_id=mh.meter_id
        WHERE mh.user_id=p_user_id AND mh.meter_id=p_meter_id AND mh.assigned=1 AND m.active=TRUE
        AND mh.assignment_date<=LAST_DAY(CONCAT(p_billing_month,'-01'))) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Medidor sin asignacion vigente para el socio y mes';
      END IF;
      IF EXISTS(SELECT 1 FROM readings r JOIN invoices i ON i.invoice_id=r.invoice_id WHERE r.meter_id=p_meter_id
        AND r.month_year=p_billing_month COLLATE utf8mb4_unicode_ci AND i.user_id<>p_user_id) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='El medidor ya fue facturado a otro socio este mes';
      END IF;
      IF v_rate_id IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='No existe tarifa para el mes y tipo de medidor';
      END IF;
      IF EXISTS(SELECT 1 FROM meter_history mh WHERE mh.user_id=p_user_id AND mh.meter_id=p_meter_id AND mh.assigned=1
        AND mh.opening_reading IS NOT NULL AND NOT EXISTS(SELECT 1 FROM readings r WHERE r.meter_id=p_meter_id
          AND r.month_year>=DATE_FORMAT(mh.assignment_date,'%Y-%m') AND r.month_year<p_billing_month COLLATE utf8mb4_unicode_ci)) THEN
        SELECT opening_reading INTO v_prev_reading FROM meter_history WHERE user_id=p_user_id AND meter_id=p_meter_id AND assigned=1 LIMIT 1;
      END IF;
      SET v_consumption = p_current_reading - v_prev_reading;`);
    updated.sp_record_reading_and_invoice=sql;
  }
  if(!updated.sp_apply_global_concept.includes('membership_lifecycle_v1')) {
    const anchor=/AND u\.exempt_from_fines\s*=\s*FALSE/i;
    if(!anchor.test(updated.sp_apply_global_concept)) throw new Error('Procedimiento de rubros desconocido; no se aplicó la migración.');
    updated.sp_apply_global_concept=updated.sp_apply_global_concept.replace(anchor,`AND u.exempt_from_fines=FALSE
      /* membership_lifecycle_v1 */ AND u.status=TRUE AND EXISTS(SELECT 1 FROM user_service_periods usp WHERE usp.user_id=u.user_id
        AND usp.start_date<=LAST_DAY(CONCAT(i.billing_month,'-01')) AND (usp.end_date IS NULL OR usp.end_date>=CONCAT(i.billing_month,'-01')))`);
  }
  await db.query(`CREATE TABLE IF NOT EXISTS user_service_periods (
    period_id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,user_id INT NOT NULL,start_date DATE NOT NULL,end_date DATE NULL,
    start_reason VARCHAR(255) NOT NULL,end_reason VARCHAR(255) NULL,opened_by INT NULL,closed_by INT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    open_user_id INT GENERATED ALWAYS AS (CASE WHEN end_date IS NULL THEN user_id ELSE NULL END) STORED,
    UNIQUE KEY uq_open_service(open_user_id),KEY ix_service_user(user_id,start_date,end_date),
    CONSTRAINT fk_service_user FOREIGN KEY(user_id) REFERENCES users(user_id)) ENGINE=InnoDB`);
  const [[column]]=await db.query("SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='meter_history' AND column_name='opening_reading'");
  if(!Number(column.n)) await db.query('ALTER TABLE meter_history ADD COLUMN opening_reading INT NULL');
  await db.query(`INSERT INTO user_service_periods(user_id,start_date,start_reason)
    SELECT user_id,COALESCE(DATE(registration_date),CURRENT_DATE),'Alta inicial importada; fechas históricas previas no verificadas'
    FROM users u WHERE status=TRUE AND NOT EXISTS(SELECT 1 FROM user_service_periods p WHERE p.user_id=u.user_id)`);
  for(const [name,sql] of Object.entries(updated)) {
    if(sql===routines[name]) continue;
    await db.query('DROP PROCEDURE '+name);
    try {await db.query(sql);} catch(error) {await db.query(routines[name]);throw error;}
  }
}
async function main() {
  require('dotenv').config({path:path.join(__dirname,'../.env'),quiet:true});
  const expected=process.argv.find(a=>a.startsWith('--database='))?.slice(11);
  if(!expected || !process.argv.includes('--apply')) throw new Error('Uso: node scripts/run-membership-migration.js --database=NOMBRE --apply');
  const db=require('../src/config/db');
  try {
    const [[target]]=await db.query('SELECT DATABASE() AS name');
    if(target.name!==expected) throw new Error('Base de datos distinta de la indicada');
    await migrate(db,path.join(__dirname,'../tmp',`membership-routines-${expected.replace(/[^a-z0-9_-]/gi,'_')}.json`));
    console.log('Migración de retiro/reingreso aplicada; facturas, pagos y saldos conservados.');
  } finally {await db.end();}
}
if(require.main===module) main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={migrate};
