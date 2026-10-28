const pool=require('../config/db');
const crypto=require('node:crypto');
const {money,assertUniqueIds,validatePaymentMethod}=require('../utils/accountingRules');
const {lockFinancialLedger,assertAccountingDateOpen}=require('../utils/periodLock');
const {assertCollectionReadings}=require('../utils/collectionReadings');
const credit=require('../utils/invoiceCredit');
const fail=(message,status=409)=>Object.assign(new Error(message),{status});
const json=value=>typeof value==='string'?JSON.parse(value):value;
const id=value=>{const n=Number(value);if(!Number.isSafeInteger(n)||n<=0)throw fail('Identificador inválido',400);return n;};
function positive(value) {
  if(!/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(String(value)) || Number(value)<=0) throw fail('Ingrese un importe positivo, con hasta dos decimales',400);
  return money(value);
}
async function balance(db,userId) {
  const [[r]]=await db.query(`SELECT COALESCE(SUM(CASE WHEN kind='deposit' THEN amount ELSE -amount END),0) balance
    FROM member_advances WHERE user_id=? AND status='posted'`,[userId]);
  return money(r.balance);
}
async function listUsers() {
  return (await pool.query(`SELECT u.user_id,u.national_id,CONCAT_WS(' ',u.last_name,u.first_name) name,u.status,
    COALESCE(SUM(CASE WHEN a.status='posted' THEN CASE WHEN a.kind='deposit' THEN a.amount ELSE -a.amount END ELSE 0 END),0) balance
    FROM users u LEFT JOIN member_advances a ON a.user_id=u.user_id
    GROUP BY u.user_id ORDER BY u.last_name,u.first_name`))[0];
}
async function account(userId) {
  const uid=id(userId), db=await pool.getConnection();
  try {
    await db.beginTransaction();
    const [[user]]=await db.query('SELECT user_id,national_id,CONCAT_WS(\' \',last_name,first_name) name,status FROM users WHERE user_id=?',[uid]);
    if(!user) throw fail('Socio no encontrado',404);
    const [entries]=await db.query(`SELECT a.*,s.username operator FROM member_advances a
      JOIN system_users s ON s.system_user_id=a.system_user_id WHERE a.user_id=? ORDER BY a.entry_id DESC`,[uid]);
    const [invoices]=await db.query("SELECT invoice_id,billing_month,total_amount,description FROM invoices WHERE user_id=? AND status='pending' AND total_amount>0 ORDER BY billing_month,invoice_id",[uid]);
    for(const i of invoices){i.remaining_amount=await credit.invoiceBalance(db,i);i.concepts=await credit.concepts(db,i.invoice_id);}
    const result={user,balance:await balance(db,uid),entries:entries.map(e=>({...e,snapshot:json(e.snapshot_json),snapshot_json:undefined})),invoices};
    await db.commit();return result;
  } catch(e){await db.rollback();throw e;}finally{db.release();}
}
async function invoicesForApplication(db,uid,ids,conceptIds=[]) {
  if(!ids.length) throw fail('Seleccione al menos una factura',400);
  const [rows]=await db.query('SELECT * FROM invoices WHERE invoice_id IN (?) ORDER BY invoice_id FOR UPDATE',[ids]);
  if(rows.length!==ids.length || rows.some(i=>i.user_id!==uid || i.status!=='pending' || Number(i.total_amount)<=0)) throw fail('Las facturas deben estar pendientes y pertenecer al socio seleccionado');
  const [paid]=await db.query("SELECT invoice_id FROM payments WHERE invoice_id IN (?) AND status='posted' LIMIT 1",[ids]);
  if(paid.length)throw fail('Existe un pago previo. Revise la factura antes de aplicar el anticipo');
  await assertCollectionReadings(db,ids);
  const items=[],found=new Set(),installments=[];
  for(const i of rows) {
    const remaining=await credit.invoiceBalance(db,i);
    const allConcepts=await credit.concepts(db,i.invoice_id);
    const selected=allConcepts.filter(c=>conceptIds.length?conceptIds.includes(c.invoice_concept_id):Number(c.remaining_amount)>0);
    for(const c of selected){
      if(Number(c.remaining_amount)<=0)throw fail('Uno de los conceptos ya está pagado. Actualice la selección');
      found.add(c.invoice_concept_id);
      if(c.agreement_id){
        let inst=installments.find(x=>x.agreement_id===c.agreement_id);
        if(!inst){inst={agreement_id:c.agreement_id,amount:0};installments.push(inst);}
        inst.amount=money(inst.amount+Number(c.remaining_amount));
      }
    }
    if(conceptIds.length&&!selected.length)throw fail('Seleccione conceptos de cada factura incluida',400);
    const amount=conceptIds.length?money(selected.reduce((s,c)=>s+Number(c.remaining_amount),0)):remaining;
    if(amount<=0||amount>remaining)throw fail('El importe seleccionado no coincide con el saldo pendiente de la factura');
    const [readings]=conceptIds.length?[[]]:await db.query('SELECT m.type meter_type,r.previous_reading,r.current_reading,r.consumption,r.amount FROM readings r JOIN meters m ON m.meter_id=r.meter_id WHERE r.invoice_id=? ORDER BY r.reading_id',[i.invoice_id]);
    items.push({invoice_id:i.invoice_id,month:i.billing_month,amount,invoice_total:money(i.total_amount),
      remaining_before:remaining,remaining_after:money(remaining-amount),description:i.description,readings,
      concepts:selected.map(c=>({...c,amount:money(c.remaining_amount)}))});
  }
  if(conceptIds.some(cid=>!found.has(cid)))throw fail('Un concepto no pertenece a las facturas seleccionadas',400);
  for(const item of installments) {
    const [[a]]=await db.query('SELECT * FROM payment_agreements WHERE agreement_id=? FOR UPDATE',[item.agreement_id]);
    if(!a || a.user_id!==uid || a.status!=='active' || money(a.remaining_amount)<item.amount)throw fail('El saldo de la cuota del convenio cambió');
  }
  return {items,installments,total:money(items.reduce((s,i)=>s+i.amount,0))};
}
function requestData(input) {
  const kind=input.kind;
  if(!['deposit','application','refund'].includes(kind))throw fail('Operación inválida',400);
  const description=String(input.description||'').trim();
  if(description.length<5||description.length>255)throw fail('Indique un detalle de 5 a 255 caracteres',400);
  const application=kind==='application';
  const data={user_id:id(input.user_id),kind,description,
    amount:application?null:positive(input.amount),
    invoice_ids:application?assertUniqueIds(input.invoice_ids,'Facturas').sort((a,b)=>a-b):[],
    payment_method:application?null:String(input.payment_method||'cash'),
    account_id:application||input.account_id==null?null:id(input.account_id),
    reference_number:application?null:String(input.reference_number||'').trim()||null};
  if(application && input.application_scope==='concepts'&&!input.concept_ids?.length)throw fail('Seleccione al menos un concepto',400);
  if(application && input.concept_ids?.length) data.concept_ids=assertUniqueIds(input.concept_ids,'Conceptos').sort((a,b)=>a-b);
  if(input.concept_ids!==undefined&&!Array.isArray(input.concept_ids))throw fail('Conceptos inválidos',400);
  if((data.concept_ids?.length||0)>2000)throw fail('Seleccione hasta 2000 conceptos',400);
  if(data.reference_number?.length>100)throw fail('Referencia demasiado larga',400);
  if(!application)validatePaymentMethod(data.payment_method,data.account_id);
  if(application && data.invoice_ids.length>500)throw fail('Seleccione hasta 500 facturas por operación',400);
  return data;
}
async function prepare(db,data) {
  const [[user]]=await db.query('SELECT user_id,status,national_id,CONCAT_WS(\' \',last_name,first_name) name FROM users WHERE user_id=? FOR UPDATE',[data.user_id]);
  if(!user)throw fail('Socio no encontrado',404);
  if(data.kind==='deposit'&&!user.status)throw fail('El socio está retirado. Puede aplicar o devolver su saldo existente; registre el reingreso antes de recibir nuevos anticipos');
  const available=await balance(db,data.user_id);
  const details=data.kind==='application'?await invoicesForApplication(db,data.user_id,data.invoice_ids,data.concept_ids):{items:[],installments:[],total:data.amount};
  if(data.kind!=='deposit' && details.total>available)throw fail(`Saldo a favor insuficiente. Disponible: $${available.toFixed(2)}. Puede registrar otro anticipo o seleccionar menos facturas`);
  let bank=null;
  if(data.account_id) {
    [[bank]]=await db.query("SELECT * FROM bank_accounts WHERE account_id=? AND status='active' FOR UPDATE",[data.account_id]);
    if(!bank)throw fail('Cuenta bancaria inexistente o inactiva');
  }
  if(data.kind==='refund')await requireFunds(db,data.payment_method,data.account_id,details.total);
  await assertAccountingDateOpen(db,new Date());
  return {...details,user,bank,balance_before:available,balance_after:money(available+(data.kind==='deposit'?details.total:-details.total))};
}
async function requireFunds(db,method,accountId,amount) {
  const b=await require('./expenseModel').calculateCurrentBalance(db);
  const available=method==='cash'?b.cash:Number(b.accounts.find(a=>a.account_id===accountId)?.current_balance||0);
  if(amount>available)throw fail('Fondos insuficientes en la caja o cuenta bancaria seleccionada');
}
const tokenFor=(data,p)=>crypto.createHash('sha256').update(JSON.stringify({data,user:p.user,total:p.total,items:p.items,installments:p.installments,balance:p.balance_before})).digest('hex');
async function quote(input) {
  const data=requestData(input),db=await pool.getConnection();
  try {await db.beginTransaction();await lockFinancialLedger(db);const p=await prepare(db,data);await db.rollback();
    return {...p,token:tokenFor(data,p)};
  }catch(e){await db.rollback();throw e;}finally{db.release();}
}
async function post(input,actor) {
  const data=requestData(input),key=String(input.idempotency_key||'');
  if(!/^[a-zA-Z0-9_-]{16,100}$/.test(key))throw fail('Falta la clave de recuperación de la operación',400);
  if(!/^[a-f0-9]{64}$/.test(String(input.token||'')))throw fail('Revise el importe antes de confirmar',400);
  const hash=crypto.createHash('sha256').update(JSON.stringify({data,token:input.token})).digest('hex');
  const db=await pool.getConnection();
  try {
    await db.beginTransaction();await lockFinancialLedger(db);
    const [[existing]]=await db.query('SELECT entry_id,request_hash,status FROM member_advances WHERE idempotency_key=?',[key]);
    if(existing) {
      if(existing.request_hash!==hash)throw fail('Esta clave pertenece a otra operación');
      await db.commit();return {entry_id:existing.entry_id,status:existing.status,idempotent:true};
    }
    const p=await prepare(db,data);
    if(tokenFor(data,p)!==input.token)throw fail('Los datos o el saldo cambiaron. Actualice y revise de nuevo antes de confirmar');
    const snapshot={...p,bank:p.bank?{bank_name:p.bank.bank_name,account_number:p.bank.account_number}:null};
    const [r]=await db.query(`INSERT INTO member_advances(user_id,system_user_id,kind,amount,payment_method,account_id,reference_number,description,idempotency_key,request_hash,snapshot_json)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`,[data.user_id,actor,data.kind,p.total,data.payment_method,data.account_id,data.reference_number,data.description,key,hash,JSON.stringify(snapshot)]);
    const eid=r.insertId;
    if(data.kind==='application') {
      for(const item of p.items) {
        await db.query('INSERT INTO advance_invoice_items(entry_id,invoice_id,amount) VALUES (?,?,?)',[eid,item.invoice_id,item.amount]);
        for(const c of item.concepts)await db.query('INSERT INTO advance_concept_items(entry_id,invoice_concept_id,amount) VALUES (?,?,?)',[eid,c.invoice_concept_id,c.amount]);
        await db.query('UPDATE invoices SET status=? WHERE invoice_id=?',[item.remaining_after===0?'paid':'pending',item.invoice_id]);
      }
      for(const i of p.installments)await db.query("UPDATE payment_agreements SET status=IF(remaining_amount-?=0,'completed','active'),remaining_amount=remaining_amount-? WHERE agreement_id=?",[i.amount,i.amount,i.agreement_id]);
    } else {
      let category=null;
      if(data.kind==='refund') {
        const [[c]]=await db.query("SELECT category_id FROM expense_categories WHERE name='Devolución de anticipos' ORDER BY category_id LIMIT 1");
        category=c?.category_id;
        if(!category)category=(await db.query("INSERT INTO expense_categories(name,description) VALUES ('Devolución de anticipos','Restitución de saldo a favor no utilizado; no es gasto de operación')"))[0].insertId;
      }
      const table=data.kind==='deposit'?'other_incomes':'expenses',date=data.kind==='deposit'?'income_date':'expense_date';
      await db.query(`INSERT INTO ${table}(system_user_id,amount,${date},description,payment_method,account_id,reference_number,advance_entry_id${category?',category_id':''})
        VALUES (?,?,CURRENT_DATE,?,?,?,?,?${category?',?':''})`,
        [actor,p.total,`${data.kind==='deposit'?'Anticipo':'Devolución de anticipo'} #${eid} - ${p.user.name}: ${data.description}`,data.payment_method,data.account_id,data.reference_number,eid,...(category?[category]:[])]);
    }
    await db.query("INSERT INTO financial_audit_log(system_user_id,action,entity_type,entity_id,after_json) VALUES (?,'ADVANCE_POSTED','member_advance',?,?)",[actor,eid,JSON.stringify({data,snapshot})]);
    await db.commit();return {entry_id:eid,status:'posted',balance:p.balance_after};
  }catch(e){await db.rollback();throw e;}finally{db.release();}
}
async function voidEntry(entryId,actor,reason) {
  const eid=id(entryId),text=String(reason||'').trim();
  if(text.length<5||text.length>255)throw fail('Indique un motivo de 5 a 255 caracteres',400);
  const db=await pool.getConnection();
  try {
    await db.beginTransaction();await lockFinancialLedger(db);
    const [[e]]=await db.query('SELECT * FROM member_advances WHERE entry_id=? FOR UPDATE',[eid]);
    if(!e)throw fail('Movimiento no encontrado',404);
    if(e.status==='voided'){await db.commit();return {entry_id:eid,status:'voided'};}
    await assertAccountingDateOpen(db,e.occurred_at);await assertAccountingDateOpen(db,new Date());
    if(e.kind==='deposit') {
      if(await balance(db,e.user_id)<money(e.amount))throw fail('El anticipo ya fue utilizado. Anule primero sus aplicaciones o devoluciones');
      await requireFunds(db,e.payment_method,e.account_id,money(e.amount));
    }
    if(e.kind==='application') {
      const p=json(e.snapshot_json);
      for(const item of p.items) {
        const [[i]]=await db.query('SELECT status FROM invoices WHERE invoice_id=? FOR UPDATE',[item.invoice_id]);
        if(!i||!['paid','pending'].includes(i.status))throw fail('La factura cambió de estado. Revise su historial antes de anular');
        const [later]=await db.query(`SELECT payment_id FROM payments WHERE invoice_id=? AND status='posted'
          UNION ALL SELECT ai.entry_id FROM advance_invoice_items ai JOIN member_advances a ON a.entry_id=ai.entry_id
          WHERE ai.invoice_id=? AND a.status='posted' AND a.entry_id>? LIMIT 1`,[item.invoice_id,item.invoice_id,eid]);
        if(later.length)throw fail('Anule primero los cobros y aplicaciones posteriores de esta factura; después podrá devolver este saldo al anticipo');
        await db.query("UPDATE invoices SET status='pending' WHERE invoice_id=?",[item.invoice_id]);
      }
      for(const i of p.installments)await db.query("UPDATE payment_agreements SET remaining_amount=remaining_amount+?,status='active' WHERE agreement_id=?",[i.amount,i.agreement_id]);
    }else {
      const table=e.kind==='deposit'?'other_incomes':'expenses';
      await db.query(`UPDATE ${table} SET status='voided',voided_at=NOW(),voided_by=?,void_reason=? WHERE advance_entry_id=?`,[actor,text,eid]);
    }
    await db.query("UPDATE member_advances SET status='voided',voided_at=NOW(),voided_by=?,void_reason=? WHERE entry_id=?",[actor,text,eid]);
    await db.query("INSERT INTO financial_audit_log(system_user_id,action,entity_type,entity_id,reason,before_json) VALUES (?,'ADVANCE_VOIDED','member_advance',?,?,?)",[actor,eid,text,JSON.stringify(e)]);
    await db.commit();return {entry_id:eid,status:'voided'};
  }catch(e){await db.rollback();throw e;}finally{db.release();}
}
async function receipt(entryId) {
  const [[e]]=await pool.query('SELECT * FROM member_advances WHERE entry_id=?',[id(entryId)]);
  if(!e)throw fail('Movimiento no encontrado',404);
  return {...e,snapshot:json(e.snapshot_json)};
}
async function balancesAt(db,cutoff) {
  // Match the cash reports' corrected-ledger criterion (posted movements).
  // Closed periods use their immutable advance_balances snapshot instead.
  return (await db.query(`SELECT a.user_id,CONCAT_WS(' ',u.last_name,u.first_name) user_name,
    SUM(CASE WHEN a.kind='deposit' THEN a.amount ELSE -a.amount END) balance
    FROM member_advances a JOIN users u ON u.user_id=a.user_id
    WHERE a.occurred_at<=? AND a.status='posted'
    GROUP BY a.user_id HAVING balance<>0 ORDER BY user_name`,[cutoff]))[0];
}
module.exports={listUsers,account,quote,post,voidEntry,receipt,balance,balancesAt};
