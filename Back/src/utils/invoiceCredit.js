const {money}=require('./accountingRules');
const {invoiceSettlements}=require('./invoiceSettlements');
const conceptCredit=(alias='ic')=>`COALESCE((SELECT SUM(aci.amount) FROM advance_concept_items aci JOIN member_advances ma ON ma.entry_id=aci.entry_id WHERE aci.invoice_concept_id=${alias}.id AND ma.status='posted'),0)`;
const advanceCredit=(alias='i')=>`COALESCE((SELECT SUM(ai.amount) FROM advance_invoice_items ai JOIN member_advances ma ON ma.entry_id=ai.entry_id WHERE ai.invoice_id=${alias}.invoice_id AND ma.status='posted'),0)`;
const outstanding=(alias='i')=>`GREATEST(0,${alias}.total_amount-COALESCE((SELECT SUM(s.invoice_amount) FROM ${invoiceSettlements} s WHERE s.invoice_id=${alias}.invoice_id AND s.status='posted'),0))`;
async function invoiceBalance(db,invoice) {
  const [[r]]=await db.query(`SELECT ${outstanding()} remaining_amount FROM invoices i WHERE invoice_id=?`,[invoice.invoice_id]);
  return money(r.remaining_amount);
}
async function concepts(db,invoiceId) {
  return (await db.query(`SELECT ic.id invoice_concept_id,ic.agreement_id,
    COALESCE(ic.description_snapshot,ac.description) description,
    COALESCE(ic.amount_snapshot,ac.amount) amount,
    COALESCE(ic.concept_type_snapshot,ac.concept_type) concept_type,
    GREATEST(0,COALESCE(ic.amount_snapshot,ac.amount)-${conceptCredit()}) remaining_amount
    FROM invoice_concept ic JOIN additional_concepts ac ON ac.concept_id=ic.concept_id
    WHERE ic.invoice_id=? ORDER BY ic.id`,[invoiceId]))[0];
}
async function assertNoAdvance(db,invoiceId) {
  const [rows]=await db.query(`SELECT ai.entry_id FROM advance_invoice_items ai JOIN member_advances a ON a.entry_id=ai.entry_id WHERE ai.invoice_id=? AND a.status='posted' LIMIT 1`,[invoiceId]);
  if(rows.length)throw Object.assign(new Error('La factura tiene saldo de anticipo aplicado. Anule primero la aplicación desde Anticipos de socios para modificar sus cargos o lecturas.'),{status:409});
}
module.exports={advanceCredit,conceptCredit,outstanding,invoiceBalance,concepts,assertNoAdvance};
