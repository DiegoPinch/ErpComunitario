// Copies schema/routines only. All fixtures and mutations use a disposable QA database.
require('dotenv').config({quiet:true});
const mysql=require('mysql2/promise');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const source=require('../src/config/db');
const target=`erpagua_lifecycle_qa_${crypto.randomBytes(6).toString('hex')}`;
let db,created=false;
async function main(){
  const [[origin]]=await source.query('SELECT DATABASE() AS name');
  assert.notEqual(target,origin.name);assert.match(target,/^erpagua_lifecycle_qa_[a-f0-9]{12}$/);
  const [tables]=await source.query("SHOW FULL TABLES WHERE Table_type='BASE TABLE'");
  const definitions=[];
  for(const t of tables){const [[r]]=await source.query('SHOW CREATE TABLE '+mysql.escapeId(Object.values(t)[0]));definitions.push(r['Create Table']);}
  await source.query('CREATE DATABASE '+mysql.escapeId(target));created=true;
  const host=(process.env.DB_HOST || 'localhost').trim();
  db=mysql.createPool({host,user:(process.env.DB_USER || 'root').trim(),password:process.env.DB_PASSWORD?.trim() || '',
    port:Number(process.env.DB_PORT)||3306,database:target,decimalNumbers:true,connectionLimit:6,
    ssl:['localhost','127.0.0.1'].includes(host)?undefined:{minVersion:'TLSv1.2',rejectUnauthorized:true}});
  const setup=await db.getConnection();
  try{await setup.query('SET FOREIGN_KEY_CHECKS=0');for(const sql of definitions)await setup.query(sql);await setup.query('SET FOREIGN_KEY_CHECKS=1');}
  finally{setup.release();}
  for(const n of ['sp_record_reading_and_invoice','sp_apply_global_concept','sp_update_invoice_total']){
    const [[r]]=await source.query('SHOW CREATE PROCEDURE '+n);await db.query(r['Create Procedure']);
  }
  require.cache[require.resolve('../src/config/db')].exports=db;
  const {today,debtSummary,assertActive}=require('../src/utils/membership');
  const date=today(),month=date.slice(0,7);
  await db.query('INSERT INTO accounting_ledger_lock(lock_id) VALUES (1)');
  const [legacy]=await db.query("INSERT INTO users(national_id,first_name,last_name,status) VALUES ('QA00000001','LEGADO','RETIRADO',0)");
  const [seed]=await db.query("INSERT INTO users(national_id,first_name,last_name,registration_date) VALUES ('QA00000002','SOCIO','ACTIVO','2020-01-01')");
  const id=seed.insertId;
  const [actorRow]=await db.query("INSERT INTO system_users(user_id,username,password,role) VALUES (?,'qa-lifecycle','NOT-A-LOGIN','treasurer')",[id]);
  const actor=actorRow.insertId;
  const {migrate}=require('./run-membership-migration');
  await migrate(db);await migrate(db);
  assert.equal((await db.query('SELECT * FROM user_service_periods'))[0].length,1);
  await require('../src/utils/databaseSchema').assertMembershipSchema(db);
  console.log('PASS migración repetible: alta importada una vez, retiro antiguo sin fecha inventada');
  let lifecycleDate=date;
  require('../src/utils/membership').today=()=>lifecycleDate;
  const lifecycle=require('../src/models/userLifecycleModel');
  const assignments=require('../src/models/meterHistoryModel');
  const readings=require('../src/models/readingsModel');
  const users=require('../src/models/usersModel');
  const invoices=require('../src/models/invoicesModel');
  const attendance=require('../src/models/attendanceModel');
  const meters=require('../src/models/metersModel');
  const input={reason:'Retiro voluntario de prueba',acknowledged:true};
  await db.query("INSERT INTO rates(meter_type,unit_price,base_limit,excess_price,start_date) VALUES ('consumo',7,10,1,'2020-01-01'),('riego',12,20,2,'2020-01-01')");
  const meterIds=[];
  for(const [type,start] of [['consumo',0],['riego',100]]){
    const m=await assignments.createAndAssignMeter({user_id:id,code:'QA-'+type,type,initial_reading:start,installation_date:date,assignment_date:date},actor);
    meterIds.push(m);
  }
  await assert.rejects(lifecycle.transition(id,'withdraw',input,actor,true),/lectura final/);
  for(const [index,m] of meterIds.entries()) await readings.recordReadingWithSP({user_id:id,meter_id:m,month_year:month,current_reading:index?100:0});
  const [[water]]=await db.query("SELECT * FROM invoices WHERE user_id=? AND invoice_type='water'",[id]);
  assert.equal(water.total_amount,19); // Full base on BOTH meters despite zero consumption.
  const [agreement]=await db.query("INSERT INTO payment_agreements(user_id,description,total_amount,remaining_amount,installment_amount,start_month) VALUES (?,'Deuda anterior',100,100,15,?)",[id,month]);
  const [concept]=await db.query("INSERT INTO additional_concepts(concept_type,description,amount,applies_to,application_month) VALUES ('installment','Cuota anterior',15,'user',?)",[month]);
  await db.query('INSERT INTO invoice_concept(invoice_id,concept_id,agreement_id,amount_snapshot) VALUES (?,?,?,15)',[water.invoice_id,concept.insertId,agreement.insertId]);
  await db.query('CALL sp_update_invoice_total(?)',[water.invoice_id]);
  assert.equal((await debtSummary(db,id)).total,119);
  const financial=async()=>({invoices:(await db.query('SELECT * FROM invoices ORDER BY invoice_id'))[0],
    readings:(await db.query('SELECT * FROM readings ORDER BY reading_id'))[0],agreements:(await db.query('SELECT * FROM payment_agreements ORDER BY agreement_id'))[0]});
  const snapshot=async()=>({money:await financial(),users:(await db.query('SELECT * FROM users ORDER BY user_id'))[0],
    assignments:(await db.query('SELECT * FROM meter_history ORDER BY history_id'))[0],
    periods:(await db.query('SELECT * FROM user_service_periods ORDER BY period_id'))[0],audits:(await db.query('SELECT * FROM financial_audit_log ORDER BY audit_id'))[0]});
  const initial=await snapshot();
  const [administration]=await db.query("INSERT INTO administrations(name,start_date) VALUES ('QA cierre','2020-01-01')");
  const [closed]=await db.query(`INSERT INTO accounting_periods(administration_id,system_user_id,title,start_date,end_date,system_balance,physical_balance,difference)
    VALUES (?,?,'QA cierre',?,?,0,0,0)`,[administration.insertId,actor,date,date]);
  await assert.rejects(lifecycle.transition(id,'withdraw',input,actor,true),/cerrado/);
  await db.query('DELETE FROM accounting_periods WHERE period_id=?',[closed.insertId]);
  let preview=await lifecycle.transition(id,'withdraw',input,actor,true);
  assert.equal(preview.debt.total,119);assert.deepEqual(await snapshot(),initial);
  await assert.rejects(lifecycle.transition(id,'withdraw',{...input,token:preview.token,acknowledged:false},actor),/Confirme/);
  await db.query('UPDATE payment_agreements SET remaining_amount=99 WHERE agreement_id=?',[agreement.insertId]);
  await assert.rejects(lifecycle.transition(id,'withdraw',{...input,token:preview.token},actor),/Cambió/);
  await db.query('UPDATE payment_agreements SET remaining_amount=100 WHERE agreement_id=?',[agreement.insertId]);
  console.log('PASS básico completo de ambos medidores, deuda sin doble cuota, vista previa sin escrituras y confirmación desactualizada bloqueada');
  preview=await lifecycle.transition(id,'withdraw',input,actor,true);
  const originalGet=db.getConnection.bind(db);
  db.getConnection=async()=>{
    const c=await originalGet();return {beginTransaction:()=>c.beginTransaction(),commit:()=>c.commit(),rollback:()=>c.rollback(),release:()=>c.release(),
      query:(sql,args)=>{if(sql.includes('INSERT INTO financial_audit_log'))throw new Error('QA fallo final');return c.query(sql,args);}};
  };
  await assert.rejects(lifecycle.transition(id,'withdraw',{...input,token:preview.token},actor),/QA fallo/);
  db.getConnection=originalGet;
  assert.deepEqual(await snapshot(),initial);
  console.log('PASS rollback de estado, períodos y TODOS los medidores si falla la auditoría final');
  const parallel=await Promise.allSettled([lifecycle.transition(id,'withdraw',{...input,token:preview.token},actor),lifecycle.transition(id,'withdraw',{...input,token:preview.token},actor)]);
  assert.equal(parallel.filter(r=>r.status==='fulfilled').length,1);assert.equal(parallel.filter(r=>r.status==='rejected').length,1);
  assert.deepEqual(await financial(),initial.money);
  const state=await lifecycle.getLifecycle(id);
  assert.equal(state.user.status,0);assert.equal(state.meters.length,0);assert.equal(state.debt.total,119);
  assert.equal(state.history.length,1);assert.ok(state.periods[0].end_date);
  await assert.rejects(lifecycle.transition(id,'withdraw',{...input,token:preview.token},actor),/ya está registrado/);
  assert.equal((await readings.getAssignmentStatus()).length,0);
  assert.equal((await invoices.getPendingUsersSummary()).find(u=>u.user_id===id).total_debt,119);
  await assert.rejects(readings.recordReadingWithSP({user_id:id,meter_id:meterIds[0],month_year:month,current_reading:2}),/retirado/);
  await assert.rejects(db.query('CALL sp_record_reading_and_invoice(?,?,?,?)',[id,meterIds[0],month,2]),/retirado/);
  await assert.rejects(require('../src/models/invoiceConceptModel').createInvoiceConcept({invoice_id:water.invoice_id,concept_id:concept.insertId}),/retirado/);
  await assert.rejects(assignments.createAndAssignMeter({user_id:id,code:'QA-NO',type:'consumo',initial_reading:0,installation_date:date},actor),/retirado/);
  await assert.rejects(users.updateUser(id,{status:true}),/Reingreso/);
  await assert.rejects(users.deleteUser(id),/Registrar retiro/);
  await assert.rejects(users.createUser({national_id:'QA00000002',first_name:'DUPLICADO',last_name:'QA'},actor),/Reingreso/);
  await assert.rejects(meters.deleteMeter(meterIds[0]),/historial/);
  const [fine]=await db.query("INSERT INTO additional_concepts(concept_type,description,amount,applies_to,application_month) VALUES ('fine','Reunión QA',5,'user',?)",[month]);
  const [meeting]=await db.query("INSERT INTO meetings(reason,meeting_date,meeting_type,concept_id) VALUES ('Reunión QA',?,'session',?)",[date,fine.insertId]);
  assert.equal((await attendance.getAttendanceByMeetingId(meeting.insertId)).some(u=>u.user_id===id),false);
  await assert.rejects(attendance.updateAttendanceBulk(meeting.insertId,[{user_id:id,attended:'no'}],actor,{application_month:month}),/inactivo/);
  await db.query("INSERT INTO attendance(meeting_id,user_id,attended) VALUES (?,?,'no')",[meeting.insertId,id]);
  assert.equal((await attendance.getAttendanceByMeetingId(meeting.insertId)).find(u=>u.user_id===id).locked,true);
  const [global]=await db.query("INSERT INTO additional_concepts(concept_type,description,amount,applies_to,application_month) VALUES ('standard','Aporte QA',3,'all',?)",[month]);
  await db.query('CALL sp_apply_global_concept(?)',[global.insertId]);
  assert.equal((await debtSummary(db,id)).total,119);
  assert.equal(await require('../src/models/paymentAgreementsModel').processActiveAgreementsForMonth(month),0);
  assert.deepEqual(await financial(),initial.money);
  console.log('PASS retiro conserva importes; bloquea lecturas, asignaciones, multas, rubros, eliminación y cambio directo de estado; historial visible');
  // Collect a retired user's complete balance using the existing atomic payment path.
  const {getCollectionQuote}=require('../src/models/collectionQuoteModel');
  const quote=await getCollectionQuote({user_id:id,all:true});assert.equal(quote.total,119);
  const payment=await require('../src/models/paymentsModel').collectCombinedPayment({invoiceIds:quote.invoice_ids,debtPayments:quote.debt_payments,
    expectedUserId:id,expectedTotal:quote.total,amountTendered:119,paymentMethod:'cash',systemUserId:actor,idempotencyKey:crypto.randomUUID()});
  const receipt=await require('../src/models/collectionReceiptsModel').getCollectionReceipt(payment.collection_id);
  assert.equal(receipt.total_due,119);assert.equal(receipt.items.length,2);assert.equal((await debtSummary(db,id)).total,0);
  assert.equal((await users.getUserById(id)).status,0);
  assert.equal((await lifecycle.retiredUsers()).find(u=>u.user_id===id).debt,0);
  const [debtOnly]=await db.query("INSERT INTO payment_agreements(user_id,description,total_amount,remaining_amount) VALUES (?,'Deuda sin factura',50,50)",[id]);
  assert.equal((await invoices.getPendingUsersSummary()).find(u=>u.user_id===id).total_debt,50);
  assert.equal((await invoices.getPendingUsersSummary()).find(u=>u.user_id===id).pending_count,0);
  console.log('PASS cobro completo y recibo de retirado; socio sin facturas pero con deuda permanece en Cobros');
  preview=await lifecycle.transition(id,'rejoin',input,actor,true);
  await lifecycle.transition(id,'rejoin',{...input,token:preview.token},actor);
  const rejoined=await lifecycle.getLifecycle(id);
  assert.equal(rejoined.user.status,1);assert.equal(rejoined.meters.length,0);assert.equal(rejoined.debt.total,50);assert.equal(rejoined.periods.length,2);
  await assert.rejects(lifecycle.transition(id,'rejoin',{...input,token:preview.token},actor),/ya está activo/);
  await assert.rejects(assignments.createMeterHistoryWithValidation({user_id:id,meter_id:meterIds[0],assignment_date:date,opening_reading:0},actor),/mes actual/);
  // A different physical meter starts from its delivery reading, even with an old reading for a former owner.
  const [oldMeter]=await db.query("INSERT INTO meters(code,type,initial_reading,installation_date) VALUES ('QA-ENTREGA','consumo',0,'2020-01-01')");
  const m=oldMeter.insertId;
  const [oldInvoice]=await db.query("INSERT INTO invoices(user_id,invoice_type,billing_month,total_amount) VALUES (?,'water','2020-01',7)",[legacy.insertId]);
  const [[rate]]=await db.query("SELECT rate_id FROM rates WHERE meter_type='consumo' LIMIT 1");
  await db.query("INSERT INTO readings(invoice_id,meter_id,rate_id,month_year,previous_reading,current_reading,consumption,excess,amount) VALUES (?,?,?,'2020-01',0,10,10,0,7)",[oldInvoice.insertId,m,rate.rate_id]);
  await assignments.createMeterHistoryWithValidation({user_id:id,meter_id:m,assignment_date:date,opening_reading:100},actor);
  assert.equal((await readings.getLatestReadingByMeter(m,month)).previous_reading,100);
  // Same-month paid water invoice requires the existing financial correction workflow, never silently overwritten.
  await assert.rejects(readings.recordReadingWithSP({user_id:id,meter_id:m,month_year:month,current_reading:102}),/pagada/);
  const newUser=await users.createUser({national_id:'QA00000003',first_name:'NUEVO',last_name:'QA'},actor);
  await db.query('UPDATE meter_history SET assigned=0,removal_date=? WHERE meter_id=?',[date,m]); // QA fixture for next owner.
  await assignments.createMeterHistoryWithValidation({user_id:newUser,meter_id:m,assignment_date:date,opening_reading:100},actor);
  await readings.recordReadingWithSP({user_id:newUser,meter_id:m,month_year:month,current_reading:102});
  const [[delivery]]=await db.query('SELECT * FROM readings WHERE meter_id=? AND month_year=?',[m,month]);
  assert.equal(delivery.previous_reading,100);assert.equal(delivery.consumption,2);assert.equal(delivery.amount,7);
  await assert.rejects(meters.updateMeter(m,{code:'QA-ENTREGA',type:'consumo',initial_reading:0,installation_date:'2020-01-01',active:false}),/lectura final/);
  console.log('PASS reingreso mantiene identidad y deuda; no reactiva medidores; lectura de entrega evita consumo anterior; factura pagada protegida');
  // Synthetic membership gap: the user is active now but had no service during January 2021.
  await db.query("UPDATE user_service_periods SET end_date='2020-12-31' WHERE user_id=? AND end_date IS NOT NULL",[id]);
  await assert.rejects(assertActive(db,id,'2021-01'),/no tenía servicio/);
  await db.query("UPDATE meetings SET meeting_date='2021-01-10' WHERE meeting_id=?",[meeting.insertId]);
  assert.equal((await attendance.getAttendanceByMeetingId(meeting.insertId)).find(u=>u.user_id===id).locked,true);
  await assert.rejects(attendance.updateAttendanceBulk(meeting.insertId,[{user_id:id,attended:'no'}],actor,{application_month:month}),/inactivo/);
  // Legacy inactive assignment can be closed without pretending to have a final historic reading.
  const [legacyMeter]=await db.query("INSERT INTO meters(code,type,initial_reading,installation_date) VALUES ('QA-LEGADO','riego',0,'2020-01-01')");
  await db.query("INSERT INTO meter_history(user_id,meter_id,assignment_date,assigned) VALUES (?,?,'2020-01-01',1)",[legacy.insertId,legacyMeter.insertId]);
  await assert.rejects(lifecycle.transition(legacy.insertId,'rejoin',input,actor,true),/Regularice/);
  const legacyMoney=await financial();preview=await lifecycle.transition(legacy.insertId,'withdraw',input,actor,true);
  await lifecycle.transition(legacy.insertId,'withdraw',{...input,token:preview.token},actor);
  assert.deepEqual(await financial(),legacyMoney);assert.equal((await lifecycle.getLifecycle(legacy.insertId)).meters.length,0);
  console.log('PASS meses sin servicio excluidos y retiro antiguo regularizado sin inventar consumos ni borrar deuda');
  // Deterministic calendar boundary, using only the disposable QA database.
  lifecycleDate=month+'-06';
  const policy=require('../src/utils/withdrawalPolicy').withdrawalPolicy(lifecycleDate);
  const [closingUser]=await db.query("INSERT INTO users(national_id,first_name,last_name,registration_date) VALUES ('QA00000004','CIERRE','ANTERIOR',?)",[policy.previous_month+'-01']);
  const closingId=closingUser.insertId;
  await db.query('INSERT INTO user_service_periods(user_id,start_date,start_reason,opened_by) VALUES (?,?,?,?)',[closingId,policy.previous_month+'-01','Alta QA',actor]);
  const [closingMeter]=await db.query("INSERT INTO meters(code,type,initial_reading,installation_date) VALUES ('QA-CIERRE','consumo',0,?)",[policy.previous_month+'-01']);
  await db.query('INSERT INTO meter_history(user_id,meter_id,assignment_date,assigned) VALUES (?,?,?,1)',[closingId,closingMeter.insertId,policy.previous_month+'-01']);
  await assert.rejects(lifecycle.transition(closingId,'withdraw',input,actor,true),/lectura final/);
  await readings.recordReadingWithSP({user_id:closingId,meter_id:closingMeter.insertId,month_year:policy.previous_month,current_reading:5});
  preview=await lifecycle.transition(closingId,'withdraw',input,actor,true);
  assert.equal(preview.meters[0].closing_month,policy.previous_month);
  assert.equal(preview.meters[0].final_reading,5);
  const beforeClosing=await financial();
  lifecycleDate=policy.cutoff_date;
  await assert.rejects(lifecycle.transition(closingId,'withdraw',{...input,token:preview.token},actor),/lectura final/);
  lifecycleDate=month+'-06';
  await lifecycle.transition(closingId,'withdraw',{...input,token:preview.token},actor);
  assert.deepEqual(await financial(),beforeClosing);
  const closedState=await lifecycle.getLifecycle(closingId);
  assert.equal(closedState.user.status,0);
  const audit=typeof closedState.history[0].after_json==='string'?JSON.parse(closedState.history[0].after_json):closedState.history[0].after_json;
  assert.equal(audit.meter_closures[0].closing_month,policy.previous_month);
  assert.equal(audit.closure_policy.cutoff_date,policy.cutoff_date);
  lifecycleDate=date;
  console.log('PASS cierre con mes anterior al inicio; límite de tres días exige mes actual; conserva cargos y audita el mes utilizado');
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(async()=>{
  if(db)await db.end();
  if(created && /^erpagua_lifecycle_qa_[a-f0-9]{12}$/.test(target)) {await source.query('DROP DATABASE '+mysql.escapeId(target));console.log('Base QA eliminada; datos financieros originales intactos');}
  await source.end();
});
