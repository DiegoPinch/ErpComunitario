// Creates a disposable schema with the configured schema structure and SYNTHETIC data only.
// Never writes financial records into the configured source database.
require('dotenv').config({quiet:true});
const mysql = require('mysql2/promise');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const source = require('../src/config/db');
const target = `erpagua_collection_qa_${crypto.randomBytes(6).toString('hex')}`;
let testPool,created=false;

async function main() {
  const [[origin]] = await source.query('SELECT DATABASE() AS name');
  assert.notEqual(target,origin.name);
  assert.match(target,/^erpagua_collection_qa_[a-f0-9]{12}$/);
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
  const payments=require('../src/models/paymentsModel');
  const {getCollectionQuote}=require('../src/models/collectionQuoteModel');
  const {getCollectionReceipt}=require('../src/models/collectionReceiptsModel');
  const {renderCollectionReceipt}=require('../src/utils/collectionReceiptPdf');
  await testPool.query('INSERT INTO accounting_ledger_lock(lock_id) VALUES (1)');
  const [user]=await testPool.query("INSERT INTO users(national_id,first_name,last_name) VALUES ('QA00000001','CLIENTE','DE PRUEBA')");
  const [actor]=await testPool.query("INSERT INTO system_users(user_id,username,password,role) VALUES (?,'qa-collections','NOT-A-LOGIN','treasurer')",[user.insertId]);
  const invoiceIds=[];
  for(let i=0;i<120;i++) {
    const [row]=await testPool.query("INSERT INTO invoices(user_id,invoice_type,billing_month,total_amount) VALUES (?,'other',?,7)",[user.insertId,`2026-${String(i%9+1).padStart(2,'0')}`]);
    invoiceIds.push(row.insertId);
  }
  for(let i=0;i<40;i++) await testPool.query('INSERT INTO payment_agreements(user_id,description,total_amount,remaining_amount) VALUES (?,?,5,5)',[user.insertId,`Deuda sintética ${i+1}`]);
  const quote=await getCollectionQuote({user_id:user.insertId,all:true});
  assert.equal(quote.total,1040);assert.equal(quote.invoices.length,120);assert.equal(quote.debts.length,40);
  const request={invoiceIds:quote.invoice_ids,debtPayments:quote.debt_payments,amountTendered:1100,
    expectedTotal:quote.total,expectedUserId:user.insertId,systemUserId:actor.insertId,paymentMethod:'cash',idempotencyKey:crypto.randomUUID()};
  // Inject failure after dozens of successful writes; nothing may remain committed.
  const originalGet=testPool.getConnection.bind(testPool);
  testPool.getConnection=async()=>{
    const conn=await originalGet();let writes=0;
    return {beginTransaction:()=>conn.beginTransaction(),commit:()=>conn.commit(),rollback:()=>conn.rollback(),release:()=>conn.release(),
      query:(sql,args)=>{if(sql.includes('INSERT INTO payments') && ++writes===60) throw new Error('QA fallo intermedio');return conn.query(sql,args);}};
  };
  await assert.rejects(payments.collectCombinedPayment(request),/QA fallo intermedio/);
  testPool.getConnection=originalGet;
  const [[afterFailure]]=await testPool.query(`SELECT (SELECT COUNT(*) FROM payments) AS payments,
    (SELECT COUNT(*) FROM debt_payments) AS debts,(SELECT COUNT(*) FROM payment_collections) AS collections,
    (SELECT COUNT(*) FROM invoices WHERE status='pending') AS pending`);
  assert.deepEqual(afterFailure,{payments:0,debts:0,collections:0,pending:120});
  console.log('PASS rollback total tras fallo en la factura 60 de 120');
  // Two simultaneous submissions with the same key commit exactly once.
  const [first,repeated]=await Promise.all([payments.collectCombinedPayment(request),payments.collectCombinedPayment(request)]);
  assert.equal(first.collection_id,repeated.collection_id);
  assert.equal(first.changeAmount,60);
  const retry=await payments.collectCombinedPayment(request);
  assert.equal(retry.collection_id,first.collection_id);assert.equal(retry.idempotent,true);
  await assert.rejects(payments.collectCombinedPayment({...request,amountTendered:1200}),/otra solicitud/);
  await assert.rejects(payments.collectCombinedPayment({...request,idempotencyKey:crypto.randomUUID()}),/pendientes/);
  console.log('PASS concurrencia, respuesta perdida/reintento y rechazo de clave con datos distintos');
  const receipt=await getCollectionReceipt(first.collection_id);
  assert.equal(receipt.items.length,160);assert.equal(receipt.total_due,1040);
  const [[audit]]=await testPool.query("SELECT after_json FROM financial_audit_log WHERE action='COLLECTION_POSTED' LIMIT 1");
  const saved=typeof audit.after_json==='string'?JSON.parse(audit.after_json):audit.after_json;
  assert.equal(saved.receipt_snapshot.items.length,160);
  await testPool.query("UPDATE payment_agreements SET description='Descripción cambiada después del pago'");
  const reprint=await getCollectionReceipt(first.collection_id);
  assert.equal(reprint.items.filter(i=>i.kind==='debt')[0].description,'Deuda sintética 1');
  const pdf=await renderCollectionReceipt(reprint);
  const out=path.resolve(__dirname,'../../tmp/pdfs');fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,'cobro-masivo-qa.pdf'),pdf);
  fs.writeFileSync(path.join(out,'cobro-masivo-qa.json'),JSON.stringify(reprint));
  console.log('PASS comprobante congelado de 160 documentos y PDF único generado');
  // One agreement: 15 invoiced + 85 direct = 100, never 115 and never update twice.
  const [agreement]=await testPool.query("INSERT INTO payment_agreements(user_id,description,total_amount,remaining_amount) VALUES (?,'Convenio con cuota',100,100)",[user.insertId]);
  const [invoice]=await testPool.query("INSERT INTO invoices(user_id,invoice_type,billing_month,total_amount) VALUES (?,'other','2026-09',15)",[user.insertId]);
  const [concept]=await testPool.query("INSERT INTO additional_concepts(concept_type,description,amount,applies_to,application_month) VALUES ('installment','Cuota de convenio',15,'user','2026-09')");
  await testPool.query('INSERT INTO invoice_concept(invoice_id,concept_id,agreement_id) VALUES (?,?,?)',[invoice.insertId,concept.insertId,agreement.insertId]);
  const mixed=await getCollectionQuote({user_id:user.insertId,all:true});
  assert.equal(mixed.total,100);assert.equal(mixed.debt_payments[0].amount,85);
  const mixedRequest={invoiceIds:mixed.invoice_ids,debtPayments:mixed.debt_payments,expectedTotal:100,amountTendered:100,
    paymentMethod:'cash',systemUserId:actor.insertId,idempotencyKey:crypto.randomUUID()};
  await assert.rejects(payments.collectCombinedPayment({...mixedRequest,expectedTotal:99}),/total cambió/);
  const mixedResult=await payments.collectCombinedPayment(mixedRequest);
  const [[balance]]=await testPool.query('SELECT remaining_amount,status FROM payment_agreements WHERE agreement_id=?',[agreement.insertId]);
  assert.deepEqual(balance,{remaining_amount:0,status:'completed'});
  const mixedReceipt=await getCollectionReceipt(mixedResult.collection_id);
  assert.equal(mixedReceipt.items.length,2);assert.equal(mixedReceipt.total_due,100);
  await payments.voidDebtPayment(mixedResult.debt_payment_ids[0],actor.insertId,'Anulación QA de abono');
  assert.equal((await getCollectionReceipt(mixedResult.collection_id)).items.filter(i=>i.status==='voided').length,1);
  console.log('PASS cuota + abono sin doble cobro, total modificado rechazado y anulación visible en reimpresión');
}

main().catch(error=>{console.error(error.message);process.exitCode=1;}).finally(async()=>{
  if(testPool) await testPool.end();
  if(created && /^erpagua_collection_qa_[a-f0-9]{12}$/.test(target)) {
    await source.query(`DROP DATABASE ${mysql.escapeId(target)}`);
    console.log('Base temporal eliminada; base original sin modificaciones');
  }
  await source.end();
});
