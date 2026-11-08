// Copies schema/routines only. All fixtures and mutations use a disposable QA database.
require('dotenv').config({quiet:true});
const mysql=require('mysql2/promise');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const source=require('../src/config/db');
const target=`erpagua_historical_qa_${crypto.randomBytes(6).toString('hex')}`;
let db,created=false;
async function main(){
  const [[origin]]=await source.query('SELECT DATABASE() AS name');
  assert.notEqual(target,origin.name);assert.match(target,/^erpagua_historical_qa_[a-f0-9]{12}$/);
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

  await db.query('INSERT INTO accounting_ledger_lock(lock_id) VALUES (1)');
  const [seed]=await db.query("INSERT INTO users(national_id,first_name,last_name) VALUES ('QA00000001','ACTOR','PRUEBA')");
  const [actorRow]=await db.query("INSERT INTO system_users(user_id,username,password,role) VALUES (?,'qa-history','NOT-A-LOGIN','treasurer')",[seed.insertId]);
  const actor=actorRow.insertId;
  const before=(await db.query('SELECT user_id,national_id,first_name,last_name,status FROM users'))[0];
  const {migrate}=require('./run-historical-debtors-migration');
  await migrate(db);await migrate(db);
  assert.deepEqual((await db.query('SELECT user_id,national_id,first_name,last_name,status FROM users'))[0],before);
  await require('../src/utils/databaseSchema').assertHistoricalDebtorsSchema(db);
  const historical=require('../src/models/historicalDebtorsModel');
  const agreements=require('../src/models/paymentAgreementsModel');
  const invoices=require('../src/models/invoicesModel');
  const input={first_name:'PERSONA',last_name:'HISTORICA',national_id:'',description:'Agua junio 2023',start_month:'2023-06',reference:'Cuaderno página 12',total_amount:14,idempotency_key:crypto.randomUUID()};
  const results=await Promise.all([historical.createHistoricalDebt(input,actor),historical.createHistoricalDebt(input,actor)]);
  assert.equal(results[0].id,results[1].id);
  const debtor=results[0];
  const [[person]]=await db.query('SELECT * FROM users WHERE user_id=?',[debtor.user_id]);
  assert.equal(person.national_id,null);assert.equal(person.status,0);assert.equal(person.is_historical_debtor,1);
  assert.equal((await db.query('SELECT * FROM user_service_periods WHERE user_id=?',[debtor.user_id]))[0].length,0);
  assert.equal((await require('../src/models/usersModel').getAllUsers()).some(u=>u.user_id===debtor.user_id),false);
  assert.equal((await require('../src/models/readingsModel').getAssignmentStatus()).some(u=>u.user_id===debtor.user_id),false);
  assert.ok((await historical.getDebtors()).some(u=>u.user_id===debtor.user_id));
  await assert.rejects(historical.createHistoricalDebt({...input,idempotency_key:crypto.randomUUID()},actor),/ya está registrada/);
  await assert.rejects(historical.createHistoricalDebt({...input,total_amount:15},actor),/otros datos/);
  await assert.rejects(historical.createHistoricalDebt({...input,total_amount:-5},actor),/mayor/);
  await assert.rejects(historical.createHistoricalDebt({...input,national_id:'inventada'},actor),/cédula/);
  console.log('PASS migración repetible; registro sin cédula, sin servicio, duplicados y reintentos concurrentes controlados');
  const counts=async()=>{
    const values=[];for(const table of ['users','payment_agreements','historical_debt_requests','financial_audit_log'])values.push((await db.query('SELECT COUNT(*) n FROM '+table))[0][0].n);
    return values;
  };
  const originalCounts=await counts();
  await assert.rejects(historical.createHistoricalDebt({...input,last_name:'FALLO FINAL',idempotency_key:crypto.randomUUID()},2147483647));
  assert.deepEqual(await counts(),originalCounts);
  const createdWithoutDocument=await historical.createHistoricalDebt({...input,last_name:'OTRA PERSONA',idempotency_key:crypto.randomUUID()},actor);
  assert.notEqual(debtor.user_id,createdWithoutDocument.user_id);
  const additional=await agreements.createAgreement({user_id:debtor.user_id,description:'Julio 2023',total_amount:7,system_user_id:actor});
  const summary=(await invoices.getPendingUsersSummary()).find(u=>u.user_id===debtor.user_id);
  assert.equal(summary.total_debt,21);assert.equal(summary.pending_count,0);assert.equal(summary.debt_count,2);
  const receivables=await require('../src/models/receivablesModel').getReceivables('2099-12-31 23:59:59');
  assert.equal(receivables.filter(r=>r.user_id===debtor.user_id).reduce((sum,r)=>sum+Number(r.total_debt),0),21);
  for(const table of ['payments','debt_payments','other_incomes','expenses'])assert.equal((await db.query('SELECT COUNT(*) n FROM '+table))[0][0].n,0);
  console.log('PASS reversión total ante fallo; varias personas sin documento; deudas suman en Cobros y reportes sin ingreso a caja');
  const quote=await require('../src/models/collectionQuoteModel').getCollectionQuote({user_id:debtor.user_id,all:true});
  assert.equal(quote.total,21);
  const payment=await require('../src/models/paymentsModel').collectCombinedPayment({invoiceIds:[],debtPayments:[{agreement_id:debtor.id,amount:7}],expectedUserId:debtor.user_id,expectedTotal:7,amountTendered:10,paymentMethod:'cash',systemUserId:actor,idempotencyKey:crypto.randomUUID()});
  const receipt=await require('../src/models/collectionReceiptsModel').getCollectionReceipt(payment.collection_id);
  assert.equal(receipt.debtor_code,debtor.debtor_code);assert.equal(receipt.national_id,null);assert.equal(receipt.total_due,7);assert.equal(receipt.change_amount,3);
  const pdf=await require('../src/utils/collectionReceiptPdf').renderCollectionReceipt(receipt);
  assert.equal(pdf.subarray(0,4).toString(),'%PDF');
  assert.equal((await invoices.getPendingUsersSummary()).find(u=>u.user_id===debtor.user_id).total_debt,14);
  const {PassThrough}=require('node:stream');
  const response=new PassThrough();const chunks=[];
  response.setHeader=()=>{};response.on('data',chunk=>chunks.push(chunk));
  response.status=()=>response;response.json=value=>{throw new Error(JSON.stringify(value));};
  const done=new Promise(resolve=>response.on('finish',resolve));
  await require('../src/controllers/pdfController').generateDebtReceiptPdf({query:{paymentId:payment.debt_payment_ids[0]}},response);
  await done;
  assert.equal(Buffer.concat(chunks).subarray(0,4).toString(),'%PDF');
  console.log('PASS abono desde el flujo de Cobros, saldo correcto y ambos recibos PDF sin cédula');

  const reports=require('../src/models/reportsModel');
  const expense=require('../src/models/expenseModel');
  const payments=require('../src/models/paymentsModel');
  const sum=(rows,key)=>Math.round(rows.reduce((s,r)=>s+Number(r[key]),0)*100)/100;
  const assertReports=async(debt,cash,bank=0)=>{
    const integral=await reports.getComprehensiveReport('2000-01-01 00:00:00','2099-12-31 23:59:59');
    const morosos=await reports.getDelinquencyReport('2026-01','2099-12');
    const balance=await expense.getCurrentBalance();
    assert.equal(sum(morosos,'total_debt'),debt);
    assert.equal(sum(integral.receivables,'total_debt'),debt);
    assert.equal(integral.accountsReceivableDetails.pendingInvoices+sum(integral.accountsReceivableDetails.pendingAgreements,'total'),debt);
    assert.equal(await expense.getGlobalDebt(),debt);
    assert.equal(balance.cash,cash);assert.equal(balance.global,cash+bank);
    assert.equal(sum(integral.incomes,'amount'),cash+bank);
    assert.equal(sum(integral.incomes.filter(r=>r.account_id==null),'amount'),cash);
    assert.equal(sum(integral.incomes.filter(r=>r.account_id!=null),'amount'),bank);
    assert.ok(morosos.some(r=>r.user_id===debtor.user_id));
    return integral;
  };
  await assertReports(28,7);
  const [retired]=await db.query("INSERT INTO users(national_id,first_name,last_name,status) VALUES ('9999999999','SOCIO','RETIRADO QA',0)");
  const retiredDebt=await agreements.createAgreement({user_id:retired.insertId,description:'Deuda anterior al retiro',total_amount:20,system_user_id:actor});
  await assertReports(48,7);
  const [bank]=await db.query("INSERT INTO bank_accounts(bank_name,account_number,initial_balance) VALUES ('BANCO QA','QA-1',0)");
  const bankRequest={debtPayments:[{agreement_id:retiredDebt,amount:8}],expectedUserId:retired.insertId,expectedTotal:8,amountTendered:8,
    paymentMethod:'transfer',accountId:bank.insertId,referenceNumber:'QA-TRANSFER',systemUserId:actor,idempotencyKey:crypto.randomUUID()};
  const transferred=await payments.collectCombinedPayment(bankRequest);
  await payments.collectCombinedPayment(bankRequest);
  const finalReport=await assertReports(40,7,8);
  assert.ok(finalReport.receivables.some(r=>r.user_id===retired.insertId && Number(r.total_debt)===12));
  const annexes=require('../src/utils/incomeAnnexes').buildIncomeAnnexes(finalReport.incomes,15);
  assert.equal(annexes.totals.agreements,15);
  assert.equal(annexes.detailRows.length,2);
  console.log('PASS retirados y sin cédula incluidos: integral, morosos y deuda global concilian; efectivo y transferencia ingresan una sola vez');
  await payments.voidDebtPayment(transferred.debt_payment_ids[0],actor,'Anulación de prueba QA');
  await assertReports(48,7);
  await payments.voidDebtPayment(payment.debt_payment_ids[0],actor,'Anulación de prueba QA');
  await assertReports(55,0);
  console.log('PASS anular cobros restaura exactamente la deuda y revierte caja/bancos e ingresos del integral');
  const [retiredInvoice]=await db.query("INSERT INTO invoices(user_id,billing_month,total_amount,status,invoice_type) VALUES (?,'2026-11',9,'pending','water')",[retired.insertId]);
  await assertReports(64,0);
  await payments.collectCombinedPayment({invoiceIds:[retiredInvoice.insertId],expectedUserId:retired.insertId,expectedTotal:9,amountTendered:10,
    paymentMethod:'cash',systemUserId:actor,idempotencyKey:crypto.randomUUID()});
  await assertReports(55,9);
  await payments.collectCombinedPayment({debtPayments:[{agreement_id:retiredDebt,amount:20}],expectedUserId:retired.insertId,expectedTotal:20,amountTendered:20,
    paymentMethod:'cash',systemUserId:actor,idempotencyKey:crypto.randomUUID()});
  const settled=await assertReports(35,29);
  assert.equal(settled.receivables.some(r=>r.user_id===retired.insertId),false);
  assert.equal((await reports.getDelinquencyReport('2026-01','2099-12')).some(r=>r.user_id===retired.insertId),false);
  console.log('PASS factura de retirado también incluida; pago total elimina su saldo de morosos e integral y conserva los ingresos en caja');
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(async()=>{
  if(db)await db.end();
  if(created && /^erpagua_historical_qa_[a-f0-9]{12}$/.test(target)) {await source.query('DROP DATABASE '+mysql.escapeId(target));console.log('Base QA eliminada; datos financieros originales intactos');}
  await source.end();
});
