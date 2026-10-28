const credit=require('../utils/invoiceCredit');
const pool = require('../config/db');
const { money, assertUniqueIds } = require('../utils/accountingRules');
const {assertCollectionReadings} = require('../utils/collectionReadings');
const invalid = message => Object.assign(new Error(message), {status:409});

const getCollectionQuote = async ({user_id, all = false, invoice_ids = [], debt_payments = []}) => {
  const userId = Number(user_id);
  if (!Number.isSafeInteger(userId) || userId <= 0 || typeof all !== 'boolean') throw invalid('Usuario o selección inválida');
  const selectedIds = assertUniqueIds(invoice_ids,'invoice_ids');
  if (!Array.isArray(debt_payments)) throw invalid('Selección de convenios inválida');
  assertUniqueIds(debt_payments.map(d=>d.agreement_id),'agreement_ids');
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[user]] = await connection.query('SELECT user_id,CONCAT_WS(\' \',first_name,last_name) AS customer FROM users WHERE user_id=?',[userId]);
    if (!user) throw invalid('Usuario no encontrado');
    const [pending] = await connection.query(`SELECT invoice_id,billing_month,total_amount FROM invoices
      WHERE user_id=? AND status='pending' AND total_amount>0 ORDER BY billing_month,invoice_id`,[userId]);
    for(const i of pending){i.invoice_total=i.total_amount;i.total_amount=await credit.invoiceBalance(connection,i);}
    const [agreements] = await connection.query(`SELECT pa.agreement_id,pa.description,pa.remaining_amount,
      pa.remaining_amount - COALESCE((SELECT SUM(GREATEST(0,COALESCE(ic.amount_snapshot,ac.amount)-${credit.conceptCredit()}))
        FROM invoice_concept ic JOIN additional_concepts ac ON ac.concept_id=ic.concept_id
        JOIN invoices i ON i.invoice_id=ic.invoice_id
        WHERE ic.agreement_id=pa.agreement_id AND i.status='pending'),0) AS available_direct_amount
      FROM payment_agreements pa WHERE pa.user_id=? AND pa.status='active' ORDER BY pa.agreement_id`,[userId]);
    const invoices = all ? pending : pending.filter(i=>selectedIds.includes(Number(i.invoice_id)));
    if (!all && invoices.length !== selectedIds.length) throw invalid('La selección cambió: revise las facturas pendientes');
    await assertCollectionReadings(connection,invoices.map(i=>i.invoice_id));
    const debts = all ? agreements.filter(a=>money(a.available_direct_amount)>0).map(a=>({agreement_id:a.agreement_id,amount:money(a.available_direct_amount),description:a.description}))
      : debt_payments.map(d=>{
        const a = agreements.find(a=>Number(a.agreement_id)===Number(d.agreement_id));
        const amount = money(d.amount);
        if (!a || amount<=0 || amount>money(a.available_direct_amount)) throw invalid('El abono supera el saldo libre del convenio; las cuotas facturadas se pagan en su factura');
        return {agreement_id:Number(d.agreement_id),amount,description:a.description};
      });
    const total = money(invoices.reduce((s,i)=>s+money(i.total_amount),0)+debts.reduce((s,d)=>s+d.amount,0));
    if (total<=0 || (!invoices.length && !debts.length)) throw invalid('No hay valores pendientes en esta selección');
    await connection.commit();
    return {user_id:userId,customer:user.customer,invoices,debts,total,invoice_ids:invoices.map(i=>i.invoice_id),
      debt_payments:debts.map(({agreement_id,amount})=>({agreement_id,amount}))};
  } catch(error) {await connection.rollback();throw error;}
  finally {connection.release();}
};
module.exports = {getCollectionQuote};
