// Disposable schema, copied structure and synthetic data only; never writes source records.
require('dotenv').config({quiet:true});
const mysql=require('mysql2/promise'), assert=require('node:assert/strict'), crypto=require('node:crypto');
const source=require('../src/config/db');
const target=`erpagua_readings_qa_${crypto.randomBytes(6).toString('hex')}`;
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
  require.cache[require.resolve('../src/config/db')].exports=testPool;
  await testPool.query('INSERT INTO accounting_ledger_lock(lock_id) VALUES(1)');
  const [u]=await testPool.query("INSERT INTO users(national_id,first_name,last_name) VALUES ('QA00000001','SOCIO','PRUEBA')");
  const userId=u.insertId;
  const [actor]=await testPool.query("INSERT INTO system_users(user_id,username,password,role) VALUES (?,'qa-readings','NOT-A-LOGIN','treasurer')",[userId]);
  const {getCollectionQuote}=require('../src/models/collectionQuoteModel');
  const {collectCombinedPayment}=require('../src/models/paymentsModel');
  const {assertCollectionReadings}=require('../src/utils/collectionReadings');
  const createInvoice=async month=>(await testPool.query("INSERT INTO invoices(user_id,invoice_type,billing_month,total_amount,status) VALUES (?,'water',?,15,'pending')",[userId,month]))[0].insertId;
  const invoiceId=await createInvoice('2026-10');
  const quote=()=>getCollectionQuote({user_id:userId,invoice_ids:[invoiceId]});
  const pay=(ids,key)=>collectCombinedPayment({invoiceIds:ids,amountTendered:15*ids.length,systemUserId:actor.insertId,idempotencyKey:key});
  const noWrites=async()=>{
    for(const table of ['payments','payment_collections','financial_audit_log']) assert.equal((await testPool.query('SELECT COUNT(*) n FROM '+table))[0][0].n,0);
  };
  assert.equal((await quote()).total,15);
  const meterIds=[];
  for(const type of ['consumo','riego']) {
    const [meter]=await testPool.query("INSERT INTO meters(code,type,initial_reading,installation_date) VALUES (?,?,0,'2026-09-01')",['QA-'+type,type]);
    meterIds.push(meter.insertId);
    await testPool.query("INSERT INTO meter_history(meter_id,user_id,assignment_date) VALUES (?,?,'2026-09-01')",[meter.insertId,userId]);
  }
  await assert.rejects(quote(),/faltan lecturas/);
  await assert.rejects(pay([invoiceId],'blocked'),/faltan lecturas/);await noWrites();
  const [rate]=await testPool.query("INSERT INTO rates(meter_type,unit_price,base_limit,excess_price,start_date) VALUES ('consumo',7,10,1,'2020-01-01')");
  const read=async(meter,id=invoiceId,month='2026-10')=>(await testPool.query(`INSERT INTO readings
    (invoice_id,meter_id,rate_id,month_year,previous_reading,current_reading,consumption,excess,amount)
    VALUES (?,?,?,?,0,0,0,0,7)`,[id,meter,rate.insertId,month]))[0].insertId;
  await read(meterIds[0]);
  await assert.rejects(quote(),/riego/);await assert.rejects(pay([invoiceId],'partial'),/riego/);await noWrites();
  const secondRead=await read(meterIds[1]);
  assert.equal((await quote()).total,15);
  await testPool.query('DELETE FROM readings WHERE reading_id=?',[secondRead]);
  await assert.rejects(pay([invoiceId],'changed-after-quote'),/riego/);await noWrites();
  await read(meterIds[1]);
  console.log('PASS sin medidores, sin lectura, falta un medidor, consumo cero y cambio posterior a revisión');
  const oldInvoice=await createInvoice('2026-08');
  await assertCollectionReadings(testPool,[oldInvoice]); // No meters assigned in August.
  const missingInvoice=await createInvoice('2026-09');
  await assert.rejects(getCollectionQuote({user_id:userId,all:true}),/faltan lecturas/);
  await assert.rejects(pay([invoiceId,missingInvoice],'batch'),/faltan lecturas/);await noWrites();
  await read(meterIds[0],missingInvoice,'2026-09');await read(meterIds[1],missingInvoice,'2026-09');
  await assertCollectionReadings(testPool,[missingInvoice]);
  await testPool.query("UPDATE meter_history SET assigned=0,removal_date='2026-10-15' WHERE user_id=?",[userId]);
  await testPool.query('DELETE FROM readings WHERE invoice_id=? AND meter_id=?',[invoiceId,meterIds[1]]);
  await assert.rejects(quote(),/riego/); // Removed meters still require their closing month's reading.
  await read(meterIds[1]);
  const laterInvoice=await createInvoice('2026-11');
  await assertCollectionReadings(testPool,[laterInvoice]); // A month after removal requires no new reading.
  console.log('PASS cobro total/lote bloqueado sin pagos parciales, historial de asignación y retiro por mes');
  const result=await pay([invoiceId],'complete');
  assert.ok(result.collection_id);
  assert.equal((await testPool.query('SELECT COUNT(*) n FROM payments'))[0][0].n,1);
  // Recovery of a committed request must not charge again or depend on later assignment changes.
  await testPool.query('DELETE FROM readings WHERE invoice_id=?',[invoiceId]);
  const replay=await pay([invoiceId],'complete');assert.equal(replay.idempotent,true);
  assert.equal(replay.collection_id,result.collection_id);
  assert.equal((await testPool.query('SELECT COUNT(*) n FROM payments'))[0][0].n,1);
  console.log('PASS cobro completo e idempotencia de recuperación conservada');
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(async()=>{
  if(testPool) await testPool.end();
  if(created && /^erpagua_readings_qa_[a-f0-9]{12}$/.test(target)) await source.query('DROP DATABASE '+mysql.escapeId(target));
  await source.end();console.log('Base temporal eliminada; registros originales intactos');
});
