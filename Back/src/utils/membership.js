const credit=require('./invoiceCredit');
const fail=(message,status=409)=>Object.assign(new Error(message),{status});
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Guayaquil',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
async function assertActive(db,userId,month) {
  const [[user]]=await db.query('SELECT status FROM users WHERE user_id=?',[userId]);
  if(!user) throw fail('Socio no encontrado',404);
  if(!user.status) throw fail('El socio está retirado. Puede cobrar su deuda, pero no registrar cargos nuevos.');
  if(month) {
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw fail('Mes inválido',400);
    const [[period]]=await db.query(`SELECT period_id FROM user_service_periods WHERE user_id=?
      AND start_date<=LAST_DAY(CONCAT(?,'-01')) AND (end_date IS NULL OR end_date>=CONCAT(?,'-01')) LIMIT 1`,[userId,month,month]);
    if(!period) throw fail('El socio no tenía servicio en ese mes. No se generan cargos durante su retiro.');
  }
}
async function debtSummary(db,userId) {
  const [invoices]=await db.query("SELECT invoice_id,billing_month,invoice_type,total_amount FROM invoices WHERE user_id=? AND status='pending' AND total_amount>0 ORDER BY billing_month,invoice_id",[userId]);
  for(const i of invoices){i.invoice_total=i.total_amount;i.total_amount=await credit.invoiceBalance(db,i);}
  const [agreements]=await db.query(`SELECT pa.agreement_id,pa.description,pa.remaining_amount,
    GREATEST(0,pa.remaining_amount-COALESCE((SELECT SUM(GREATEST(0,COALESCE(ic.amount_snapshot,ac.amount)-${credit.conceptCredit()})) FROM invoice_concept ic
      JOIN additional_concepts ac ON ac.concept_id=ic.concept_id JOIN invoices i ON i.invoice_id=ic.invoice_id
      WHERE ic.agreement_id=pa.agreement_id AND i.status='pending'),0)) AS direct_balance
    FROM payment_agreements pa WHERE pa.user_id=? AND pa.status='active' AND pa.remaining_amount>0 ORDER BY pa.agreement_id`,[userId]);
  const total=Math.round((invoices.reduce((s,i)=>s+Number(i.total_amount),0)+agreements.reduce((s,a)=>s+Number(a.direct_balance),0))*100)/100;
  return {invoices,agreements,total};
}
module.exports={fail,today,assertActive,debtSummary};
