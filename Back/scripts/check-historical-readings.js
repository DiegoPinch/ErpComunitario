// Schema-only QA database. All test readings and invoices are isolated from real accounts.
require('dotenv').config({quiet:true});
const mysql=require('mysql2/promise');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const source=require('../src/config/db');
const target='erpagua_readings_qa_'+crypto.randomBytes(6).toString('hex');
let db,created=false;
async function main(){
  const [[origin]]=await source.query('SELECT DATABASE() name');
  assert.notEqual(origin.name,target);
  const [tables]=await source.query("SHOW FULL TABLES WHERE Table_type='BASE TABLE'");
  const definitions=[];
  for(const row of tables)definitions.push((await source.query('SHOW CREATE TABLE '+mysql.escapeId(Object.values(row)[0])))[0][0]['Create Table']);
  await source.query('CREATE DATABASE '+mysql.escapeId(target));created=true;
  const host=(process.env.DB_HOST||'localhost').trim();
  db=mysql.createPool({host,user:(process.env.DB_USER||'root').trim(),password:process.env.DB_PASSWORD?.trim()||'',
    port:Number(process.env.DB_PORT)||3306,database:target,decimalNumbers:true,
    ssl:['localhost','127.0.0.1'].includes(host)?undefined:{minVersion:'TLSv1.2',rejectUnauthorized:true}});
  const setup=await db.getConnection();
  try {await setup.query('SET FOREIGN_KEY_CHECKS=0');for(const sql of definitions)await setup.query(sql);await setup.query('SET FOREIGN_KEY_CHECKS=1');}
  finally {setup.release();}
  for(const name of ['sp_record_reading_and_invoice','sp_update_invoice_total']){
    const [[row]]=await source.query('SHOW CREATE PROCEDURE '+name);await db.query(row['Create Procedure']);
  }
  const [rates]=await source.query('SELECT * FROM rates');
  for(const rate of rates)await db.query('INSERT INTO rates SET ?',rate);
  await db.query('INSERT INTO accounting_ledger_lock(lock_id) VALUES (1)');
  const [user]=await db.query("INSERT INTO users(national_id,first_name,last_name,status) VALUES ('9999999999','LECTURAS','PRUEBA HISTORICA',1)");
  await db.query("INSERT INTO user_service_periods(user_id,start_date,start_reason) VALUES (?,'2026-01-01','Prueba aislada')",[user.insertId]);
  const [meter]=await db.query("INSERT INTO meters(code,type,initial_reading,installation_date,active) VALUES ('QA-HIST','consumo',16,'2026-01-01',1)");
  await db.query("INSERT INTO meter_history(user_id,meter_id,assignment_date,assigned,opening_reading) VALUES (?,?,'2026-01-01',1,16)",[user.insertId,meter.insertId]);
  require.cache[require.resolve('../src/config/db')].exports=db;
  const readings=require('../src/models/readingsModel');
  for(let month=1;month<=10;month++){
    const period='2026-'+String(month).padStart(2,'0');
    await readings.recordReadingWithSP({user_id:user.insertId,meter_id:meter.insertId,month_year:period,current_reading:16+(month-1)*11});
    const [[row]]=await db.query('SELECT * FROM readings WHERE meter_id=? AND month_year=?',[meter.insertId,period]);
    assert.equal(row.consumption,month===1?0:11);
    assert.equal(row.amount,month===1?1.5:1.78);
    assert.equal(row.previous_reading,month===1?16:16+(month-2)*11);
  }
  // Repeating a save must update the existing month, not create another invoice.
  await readings.recordReadingWithSP({user_id:user.insertId,meter_id:meter.insertId,month_year:'2026-10',current_reading:115});
  assert.equal((await db.query('SELECT COUNT(*) n FROM readings'))[0][0].n,10);
  assert.equal((await db.query('SELECT COUNT(*) n FROM invoices'))[0][0].n,10);
  await assert.rejects(readings.recordReadingWithSP({user_id:user.insertId,meter_id:meter.insertId,month_year:'2025-12',current_reading:16}),/no tenía servicio/);
  assert.equal((await db.query('SELECT COUNT(*) n FROM payments'))[0][0].n,0);
  console.log('PASS enero a octubre con backend y procedimientos reales: básico, exceso, lectura anterior y reintento sin duplicados. Mes anterior al servicio bloqueado.');
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
  if(db)await db.end();
  if(created && /^erpagua_readings_qa_[a-f0-9]{12}$/.test(target))await source.query('DROP DATABASE '+mysql.escapeId(target));
  await source.end();
  console.log('Pruebas finalizadas; base QA eliminada. No se registraron lecturas ni facturas en la base real.');
});
