// Disposable schema, copied structure and synthetic data only; never writes source records.
require('dotenv').config({quiet:true});
const mysql=require('mysql2/promise'), assert=require('node:assert/strict'), crypto=require('node:crypto');
const source=require('../src/config/db');
const target=`erpagua_late_qa_${crypto.randomBytes(6).toString('hex')}`;
let testPool,created=false;
async function main() {
  const [[origin]]=await source.query('SELECT DATABASE() name');
  assert.notEqual(target,origin.name);
  const [tables]=await source.query("SHOW FULL TABLES WHERE Table_type='BASE TABLE'");
  const definitions=[];
  for(const table of tables) {
    const [[row]]=await source.query('SHOW CREATE TABLE '+mysql.escapeId(Object.values(table)[0]));
    definitions.push(row['Create Table']);
  }
  await source.query('CREATE DATABASE '+mysql.escapeId(target));created=true;
  const host=(process.env.DB_HOST || 'localhost').trim();
  testPool=mysql.createPool({host,user:(process.env.DB_USER || 'root').trim(),password:process.env.DB_PASSWORD?.trim() || '',
    port:Number(process.env.DB_PORT) || (['localhost','127.0.0.1'].includes(host)?3306:4000),database:target,decimalNumbers:true,
    ssl:['localhost','127.0.0.1'].includes(host)?undefined:{minVersion:'TLSv1.2',rejectUnauthorized:true}});
  const setup=await testPool.getConnection();
  try {await setup.query('SET FOREIGN_KEY_CHECKS=0');for(const sql of definitions) await setup.query(sql);await setup.query('SET FOREIGN_KEY_CHECKS=1');}
  finally {setup.release();}
  await require('./run-attendance-late-migration').migrate(testPool);
  await require('./run-attendance-late-migration').migrate(testPool);
  require.cache[require.resolve('../src/config/db')].exports=testPool;
  const [[routine]]=await source.query('SHOW CREATE PROCEDURE sp_update_invoice_total');
  await testPool.query(routine['Create Procedure']);
  await testPool.query('INSERT INTO accounting_ledger_lock(lock_id) VALUES(1)');
  const userIds=[];
  for(let n=1;n<=2;n++) {
    const [u]=await testPool.query("INSERT INTO users(national_id,first_name,last_name) VALUES (?,'SOCIO','PRUEBA')",['QA-LATE-'+n]);
    userIds.push(u.insertId);
    await testPool.query("INSERT INTO user_service_periods(user_id,start_date,start_reason) VALUES (?,'2000-01-01','Alta QA')",[u.insertId]);
  }
  const [actor]=await testPool.query("INSERT INTO system_users(user_id,username,password,role) VALUES (?,'qa-late','NOT-A-LOGIN','treasurer')",[userIds[0]]);
  const meetings=require('../src/models/meetingsModel'),attendance=require('../src/models/attendanceModel');
  const configs=require('../src/models/fineConfigurationsModel');
  const month=require('../src/utils/fineSafety').monthWindow().current;
  const config={name:'Tarifa QA',fine_type:'session',default_amount:5,late_amount:1};
  const configId=await configs.createConfig(config);
  const event={reason:'Sesión QA',meeting_type:'session',meeting_date:month+'-01',application_month:month,fine_config_id:configId,fine_amount:5};
  const id=await meetings.createMeeting(event);
  await configs.updateConfig(configId,{...config,late_amount:2});
  const futureId=await meetings.createMeeting(event);
  assert.equal((await meetings.getMeetingById(id)).late_fine_amount,1);
  assert.equal((await meetings.getMeetingById(futureId)).late_fine_amount,2);
  await assert.rejects(configs.updateConfig(configId,{...config,late_amount:-1}),/importe/);
  await assert.rejects(meetings.createMeeting({...event,late_fine_amount:1.234}),/importe/);
  console.log('PASS tarifa configurable, sesión conserva $1, nueva sesión usa $2 y validación de importes');
  const opts={application_month:month,reason:'Corrección de prueba'};
  const record={user_id:userIds[0],attended:'late',observations:'Llegó después del inicio'};
  const apply=(records,extra={})=>attendance.updateAttendanceBulk(id,records,actor.insertId,{...opts,...extra});
  const snapshot=async()=>({invoices:(await testPool.query('SELECT * FROM invoices ORDER BY invoice_id'))[0],
    links:(await testPool.query('SELECT * FROM invoice_concept ORDER BY id'))[0],
    attendance:(await testPool.query('SELECT * FROM attendance ORDER BY attendance_id'))[0],
    audit:(await testPool.query('SELECT * FROM financial_audit_log ORDER BY audit_id'))[0]});
  const before=await snapshot();
  const review=await apply([record],{preview:true});
  assert.equal(review.added_amount,1);assert.deepEqual(await snapshot(),before);
  await apply([record],{token:review.token});
  const invoiceId=(await snapshot()).invoices[0].invoice_id;
  const check=async(amount,links=1)=>{
    const s=await snapshot();assert.equal(s.invoices.find(i=>i.invoice_id===invoiceId).total_amount,amount);
    assert.equal(s.links.filter(l=>l.invoice_id===invoiceId).length,links);return s;
  };
  assert.match((await check(1)).links[0].description_snapshot,/atraso/);
  assert.equal((await apply([record])).changes,0);await check(1);
  await apply([{...record,attended:'no'}]);assert.match((await check(5)).links[0].description_snapshot,/Inasistencia/);
  const correction=await apply([record],{preview:true});
  assert.equal(correction.added_amount,1);assert.equal(correction.removed_amount,5);assert.equal(correction.net_amount,-4);
  await apply([record],{token:correction.token});await check(1);
  await apply([{...record,attended:'justified'}]);await check(0,0);
  await apply([record]);await check(1);
  await assert.rejects(meetings.updateMeeting(id,{...event,late_fine_amount:3}),/ya tiene asistencia/);
  console.log('PASS vista previa, atraso/falta/justificado, sustitución sin duplicados e historial de tarifa bloqueado');
  const changed={...record,observations:'Nueva observación'};
  const stale=await apply([changed],{preview:true});
  await apply([{...record,observations:'Cambio concurrente'}]);
  await assert.rejects(apply([changed],{token:stale.token}),/cambió/);
  await check(1);
  await testPool.query("UPDATE invoices SET status='paid' WHERE invoice_id=?",[invoiceId]);
  const protectedState=await snapshot();
  await assert.rejects(apply([{...record,attended:'yes'},{user_id:userIds[1],attended:'late'}]),/No se guardó/);
  assert.deepEqual(await snapshot(),protectedState);
  await testPool.query("UPDATE invoices SET status='pending' WHERE invoice_id=?",[invoiceId]);
  const beforeFailure=await snapshot(), originalGet=testPool.getConnection.bind(testPool);
  testPool.getConnection=async()=>{
    const db=await originalGet();return {beginTransaction:()=>db.beginTransaction(),commit:()=>db.commit(),rollback:()=>db.rollback(),release:()=>db.release(),
      query:(sql,args)=>{if(sql.includes('INSERT INTO financial_audit_log')) throw new Error('Fallo QA');return db.query(sql,args);}};
  };
  await assert.rejects(apply([{...record,attended:'no'}]),/Fallo QA/);testPool.getConnection=originalGet;
  assert.deepEqual(await snapshot(),beforeFailure);
  console.log('PASS revisión desactualizada, factura pagada, lote atómico y rollback de fallo al guardar');
  // Individual automatic writes: expected state, displayed tariffs and idempotent retry.
  const automatic={automatic:true,fine_amount:5,late_fine_amount:1};
  const current=async()=> (await testPool.query('SELECT attended,observations FROM attendance WHERE meeting_id=? AND user_id=?',[id,record.user_id]))[0][0];
  const expected=async()=> {const row=await current();return JSON.stringify([row.attended,String(row.observations || '').trim()]);};
  const individual={...record,attended:'no',expected:await expected()};
  const saved=await apply([individual],automatic);
  assert.ok(saved.record.attendance_id);assert.equal(saved.record.attended,'no');await check(5);
  const once=await snapshot();
  assert.equal((await apply([individual],automatic)).changes,0);
  assert.deepEqual(await snapshot(),once);
  await assert.rejects(apply([{...individual,attended:'justified'}],automatic),/cambió/);
  await assert.rejects(apply([{...record,expected:await expected()}],{...automatic,late_fine_amount:2}),/tarifas/);
  await assert.rejects(apply([record],automatic),/estado anterior/);
  await assert.rejects(apply([{...record,expected:await expected()}],{...automatic,application_month:'2098-01'}),/mes/);
  await testPool.query("UPDATE invoices SET status='paid' WHERE invoice_id=?",[invoiceId]);
  await assert.rejects(apply([{...record,expected:await expected()}],automatic),/No se guardó/);
  await testPool.query("UPDATE invoices SET status='pending' WHERE invoice_id=?",[invoiceId]);
  await apply([{...record,expected:await expected()}],automatic);await check(1);
  console.log('PASS guardado individual, reintento sin duplicar, concurrencia, tarifa/mes desactualizados y factura protegida');
  const {correctMeetingMonth}=require('../src/models/meetingMonthModel');
  const move={from_month:month,to_month:'2098-11',reason:'Corrección QA de mes'};
  const moveReview=await correctMeetingMonth(id,move,actor.insertId,true);
  assert.equal(moveReview.amount,1);
  await correctMeetingMonth(id,{...move,token:moveReview.token},actor.insertId);
  const moved=await snapshot();assert.equal(moved.links[0].amount_snapshot,1);assert.match(moved.links[0].description_snapshot,/atraso/);
  assert.equal(moved.invoices.find(i=>i.invoice_id===moved.links[0].invoice_id).billing_month,'2098-11');
  const [admin]=await testPool.query("INSERT INTO administrations(name,start_date) VALUES ('QA','2098-01-01')");
  await testPool.query("INSERT INTO accounting_periods(administration_id,system_user_id,title,start_date,end_date,system_balance,physical_balance,difference) VALUES (?,?,'Cierre QA','2098-11-01','2098-11-30',0,0,0)",[admin.insertId,actor.insertId]);
  await assert.rejects(apply([{...record,attended:'yes'}],{application_month:'2098-11'}),/cerrado/);
  console.log('PASS traslado de mes conserva importe/descripción de atraso y cierre contable bloquea cambios');
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(async()=>{
  if(testPool) await testPool.end();
  if(created && /^erpagua_late_qa_[a-f0-9]{12}$/.test(target)) await source.query('DROP DATABASE '+mysql.escapeId(target));
  await source.end();console.log('Base temporal eliminada; registros originales intactos');
});
