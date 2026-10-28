// Creates a disposable schema with the configured schema structure and SYNTHETIC data only.
// Never writes financial records into the configured source database.
require('dotenv').config({quiet:true});
const mysql = require('mysql2/promise');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const source = require('../src/config/db');
const target = `erpagua_meeting_qa_${crypto.randomBytes(6).toString('hex')}`;
let testPool,created=false;

async function main() {
  const [[origin]] = await source.query('SELECT DATABASE() AS name');
  assert.notEqual(target,origin.name);
  assert.match(target,/^erpagua_meeting_qa_[a-f0-9]{12}$/);
  const [tables] = await source.query('SHOW FULL TABLES WHERE Table_type=\'BASE TABLE\'');
  const definitions=[];
  for(const table of tables) {
    const name=Object.values(table)[0];
    const [[definition]]=await source.query(`SHOW CREATE TABLE ${mysql.escapeId(name)}`);
    definitions.push(definition['Create Table']);
  }
  await source.query(`CREATE DATABASE ${mysql.escapeId(target)}`);
  created=true;
  const host=(process.env.DB_HOST || 'localhost').trim();
  testPool=mysql.createPool({host,user:(process.env.DB_USER || 'root').trim(),password:process.env.DB_PASSWORD?.trim() || '',
    port:Number(process.env.DB_PORT) || (['localhost','127.0.0.1'].includes(host)?3306:4000),database:target,
    decimalNumbers:true,connectionLimit:6,
    ssl:['localhost','127.0.0.1'].includes(host)?undefined:{minVersion:'TLSv1.2',rejectUnauthorized:true}});
  const setup=await testPool.getConnection();
  try {
    await setup.query('SET FOREIGN_KEY_CHECKS=0');
    for(const sql of definitions) await setup.query(sql);
    await setup.query('SET FOREIGN_KEY_CHECKS=1');
  } finally {setup.release();}
  require.cache[require.resolve('../src/config/db')].exports=testPool;
  await testPool.query('INSERT INTO accounting_ledger_lock(lock_id) VALUES (1)');
  const [user]=await testPool.query("INSERT INTO users(national_id,first_name,last_name) VALUES ('QA00000001','CLIENTE','DE PRUEBA')");
  const [actor]=await testPool.query("INSERT INTO system_users(user_id,username,password,role) VALUES (?,'qa-collections','NOT-A-LOGIN','treasurer')",[user.insertId]);

  const {correctMeetingMonth}=require('../src/models/meetingMonthModel');
  const {updateMeeting}=require('../src/models/meetingsModel');
  const [[routine]]=await source.query('SHOW CREATE PROCEDURE sp_update_invoice_total');
  await testPool.query(routine['Create Procedure']);
  const [user2]=await testPool.query("INSERT INTO users(national_id,first_name,last_name) VALUES ('QA00000002','SEGUNDO','SOCIO')");
  const [concept]=await testPool.query("INSERT INTO additional_concepts(concept_type,description,amount,applies_to,application_month) VALUES ('fine','Multa original',5,'user','2026-08')");
  const [meeting]=await testPool.query("INSERT INTO meetings(reason,meeting_date,meeting_type,concept_id) VALUES ('Sesión de prueba','2026-08-12','session',?)",[concept.insertId]);
  const sources=[];
  for(const [userId,amount] of [[user.insertId,5],[user2.insertId,7]]) {
    const [invoice]=await testPool.query("INSERT INTO invoices(user_id,invoice_type,billing_month,total_amount) VALUES (?,'water','2026-08',?)",[userId,amount]);
    sources.push(invoice.insertId);
    await testPool.query("INSERT INTO invoice_concept(invoice_id,concept_id,amount_snapshot,description_snapshot,concept_type_snapshot) VALUES (?,?,?,'Descripción original','fine')",[invoice.insertId,concept.insertId,amount]);
    await testPool.query("INSERT INTO attendance(meeting_id,user_id,attended) VALUES (?,?,'no')",[meeting.insertId,userId]);
  }
  const [dest]=await testPool.query("INSERT INTO invoices(user_id,invoice_type,billing_month,total_amount) VALUES (?,'water','2026-09',3)",[user.insertId]);
  const [other]=await testPool.query("INSERT INTO additional_concepts(concept_type,description,amount,applies_to,application_month) VALUES ('fine','Otra multa',3,'user','2026-09')");
  await testPool.query('INSERT INTO invoice_concept(invoice_id,concept_id,amount_snapshot) VALUES (?,?,3)',[dest.insertId,other.insertId]);
  const req={from_month:'2026-08',to_month:'2026-09',reason:'Mes seleccionado por error'};
  const before=async()=>({
    links:(await testPool.query('SELECT * FROM invoice_concept ORDER BY id'))[0],
    invoices:(await testPool.query('SELECT invoice_id,billing_month,total_amount,status FROM invoices ORDER BY invoice_id'))[0],
    concept:(await testPool.query('SELECT * FROM additional_concepts ORDER BY concept_id'))[0],
    attendance:(await testPool.query('SELECT * FROM attendance ORDER BY attendance_id'))[0],
    audits:(await testPool.query('SELECT * FROM financial_audit_log ORDER BY audit_id'))[0]
  });
  const initial=await before();
  const summary=await correctMeetingMonth(meeting.insertId,req,actor.insertId,true);
  assert.equal(summary.fines,2);assert.equal(summary.amount,12);assert.equal(summary.new_invoices,1);
  assert.deepEqual(await before(),initial);
  console.log('PASS vista previa con asistencia registrada, importes históricos y ninguna escritura');

  for(const invoiceId of [sources[0],dest.insertId]) {
    await testPool.query("UPDATE invoices SET status='paid' WHERE invoice_id=?",[invoiceId]);
    await assert.rejects(correctMeetingMonth(meeting.insertId,req,actor.insertId,true),/pagada/);
    await testPool.query("UPDATE invoices SET status='pending' WHERE invoice_id=?",[invoiceId]);
  }
  const [admin]=await testPool.query("INSERT INTO administrations(name,start_date) VALUES ('QA','2026-01-01')");
  const [period]=await testPool.query("INSERT INTO accounting_periods(administration_id,system_user_id,title,start_date,end_date,system_balance,physical_balance,difference) VALUES (?,?,'Cierre QA','2026-08-01','2026-08-31',0,0,0)",[admin.insertId,actor.insertId]);
  await assert.rejects(correctMeetingMonth(meeting.insertId,req,actor.insertId,true),/cerrado/);
  // Nonfinancial edits remain possible even when the month is closed.
  await updateMeeting(meeting.insertId,{reason:'Acta corregida',meeting_date:'2026-08-12',meeting_type:'session',fine_config_id:null,
    fine_amount:5,application_month:'2026-08',minutes:'Acta de prueba'});
  await testPool.query('DELETE FROM accounting_periods WHERE period_id=?',[period.insertId]);
  await assert.rejects(correctMeetingMonth(meeting.insertId,{...req,token:summary.token},actor.insertId),/datos cambiaron/);
  console.log('PASS pagos de origen/destino, cierre contable y vista previa desactualizada bloqueados; acta editable');

  const review=await correctMeetingMonth(meeting.insertId,req,actor.insertId,true);
  const beforeFailure=await before();
  const originalGet=testPool.getConnection.bind(testPool);
  testPool.getConnection=async()=>{
    const conn=await originalGet();
    return {beginTransaction:()=>conn.beginTransaction(),commit:()=>conn.commit(),rollback:()=>conn.rollback(),release:()=>conn.release(),
      query:(sql,args)=>{if(sql.includes('INSERT INTO financial_audit_log')) throw new Error('QA fallo después de trasladar');return conn.query(sql,args);}};
  };
  await assert.rejects(correctMeetingMonth(meeting.insertId,{...req,token:review.token},actor.insertId),/QA fallo/);
  testPool.getConnection=originalGet;
  assert.deepEqual(await before(),beforeFailure);
  console.log('PASS rollback de enlaces, mes, nuevas facturas y totales si falla el último registro');

  await correctMeetingMonth(meeting.insertId,{...req,token:review.token},actor.insertId);
  const final=await before();
  assert.equal(final.concept.find(c=>c.concept_id===concept.insertId).application_month,'2026-09');
  assert.deepEqual(final.attendance,initial.attendance);
  assert.equal(final.invoices.filter(i=>sources.includes(i.invoice_id)).reduce((s,i)=>s+i.total_amount,0),0);
  assert.equal(final.invoices.find(i=>i.invoice_id===dest.insertId).total_amount,8);
  assert.equal(final.invoices.find(i=>i.billing_month==='2026-09' && i.invoice_id!==dest.insertId).total_amount,7);
  assert.equal(final.invoices.reduce((s,i)=>s+i.total_amount,0),15);
  assert.equal(final.links.filter(l=>l.concept_id===concept.insertId).length,2);
  assert.equal(final.links.filter(l=>l.concept_id===concept.insertId).reduce((s,l)=>s+l.amount_snapshot,0),12);
  assert.equal(final.audits.filter(a=>a.action==='MEETING_MONTH_CORRECTED').length,1);
  await assert.rejects(correctMeetingMonth(meeting.insertId,{...req,token:review.token},actor.insertId),/mes cambió/);
  console.log('PASS traslado completo, totales conservados, asistencia intacta, auditoría y reintento sin duplicar');
}

main().catch(error=>{console.error(error.message);process.exitCode=1;}).finally(async()=>{
  if(testPool) await testPool.end();
  if(created && /^erpagua_meeting_qa_[a-f0-9]{12}$/.test(target)) {
    await source.query(`DROP DATABASE ${mysql.escapeId(target)}`);
    console.log('Base temporal eliminada; base original sin modificaciones');
  }
  await source.end();
});
