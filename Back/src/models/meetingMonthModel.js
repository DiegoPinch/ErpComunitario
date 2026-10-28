const crypto = require('node:crypto');
const pool = require('../config/db');
const {lockFinancialLedger,assertAccountingDateOpen} = require('../utils/periodLock');
const {fail,assertMonthOpen,invoiceBlock} = require('../utils/fineSafety');
const {money} = require('../utils/accountingRules');

// La vista previa y la confirmación usan exactamente las mismas validaciones.
async function correctMeetingMonth(id, request, actor, preview=false) {
  if (!Number.isSafeInteger(Number(id)) || Number(id)<=0) throw fail('Sesión inválida',400);
  if (!actor) throw fail('Responsable requerido',401);
  const reason=String(request.reason || '').trim();
  if (reason.length<5 || reason.length>255) throw fail('Indique un motivo de corrección entre 5 y 255 caracteres',400);
  const db=await pool.getConnection();
  try {
    await db.beginTransaction();
    await lockFinancialLedger(db);
    const [[meeting]]=await db.query(`SELECT m.*,ac.application_month,ac.amount FROM meetings m
      JOIN additional_concepts ac ON ac.concept_id=m.concept_id WHERE m.meeting_id=? FOR UPDATE`,[id]);
    if (!meeting) throw fail('Sesión no encontrada',404);
    if (request.from_month!==meeting.application_month) throw fail('El mes cambió. Abra nuevamente la sesión antes de corregirlo.');
    if (request.to_month===meeting.application_month) throw fail('Seleccione un mes diferente',400);
    await assertMonthOpen(db,meeting.application_month);
    await assertMonthOpen(db,request.to_month);
    await assertAccountingDateOpen(db,new Date());
    const [links]=await db.query(`SELECT ic.*,i.user_id,i.status,i.issue_date,i.billing_month,i.total_amount,
      COALESCE(ic.amount_snapshot,ac.amount) AS fine_amount
      FROM invoice_concept ic JOIN invoices i ON i.invoice_id=ic.invoice_id
      JOIN additional_concepts ac ON ac.concept_id=ic.concept_id
      WHERE ic.concept_id=? ORDER BY i.user_id,ic.id FOR UPDATE`,[meeting.concept_id]);
    const [attendance]=await db.query('SELECT user_id,attended FROM attendance WHERE meeting_id=? ORDER BY user_id',[id]);
    const users=new Set();
    const plans=[];
    for (const link of links) {
      if (users.has(link.user_id)) throw fail('La sesión tiene multas duplicadas para un socio. Revise sus facturas antes de trasladarlas.');
      users.add(link.user_id);
      if (link.billing_month!==meeting.application_month) throw fail('Una multa está vinculada a otro mes. Revise las facturas antes de corregir la sesión.');
      const sourceBlock=await invoiceBlock(db,link);
      if(sourceBlock) throw fail(`Factura de origen #${link.invoice_id}: ${sourceBlock}`);
      const [destinations]=await db.query(`SELECT * FROM invoices WHERE user_id=? AND invoice_type='water'
        AND billing_month=? ORDER BY invoice_id FOR UPDATE`,[link.user_id,request.to_month]);
      if(destinations.length>1) throw fail(`Socio #${link.user_id}: hay varias facturas en el mes destino; revise los duplicados.`);
      const destination=destinations[0];
      if(destination) {
        const destinationBlock=await invoiceBlock(db,destination);
        if(destinationBlock) throw fail(`Factura de destino #${destination.invoice_id}: ${destinationBlock}`);
      }
      plans.push({link,destination});
    }
    if(attendance.some(a=>['no','late'].includes(a.attended) && !users.has(a.user_id))) {
      throw fail('Hay una inasistencia o atraso sin multa vinculada. Revise la asistencia antes de cambiar el mes.');
    }
    const token=crypto.createHash('sha256').update(JSON.stringify({meeting,plans,attendance,to_month:request.to_month,reason})).digest('hex');
    const summary={from_month:meeting.application_month,to_month:request.to_month,
      fines:links.length,amount:money(links.reduce((s,l)=>s+money(l.fine_amount),0)),
      new_invoices:plans.filter(p=>!p.destination).length,token};
    if(preview) {await db.rollback();return summary;}
    if(request.token!==token) throw fail('Los datos cambiaron desde la revisión. Revise nuevamente el traslado antes de confirmar.');
    const affected=new Set();
    const moved=[];
    for(const {link,destination} of plans) {
      let targetId=destination?.invoice_id;
      if(!targetId) {
        const [created]=await db.query(`INSERT INTO invoices (user_id,invoice_type,billing_month,description,total_amount,issue_date,status)
          VALUES (?,'water',?,'Factura Mensual',0,CURRENT_DATE,'pending')`,[link.user_id,request.to_month]);
        targetId=created.insertId;
      }
      await db.query('UPDATE invoice_concept SET invoice_id=? WHERE id=?',[targetId,link.id]);
      affected.add(link.invoice_id);affected.add(targetId);
      moved.push({user_id:link.user_id,from_invoice:link.invoice_id,to_invoice:targetId,amount:money(link.fine_amount)});
    }
    await db.query('UPDATE additional_concepts SET application_month=? WHERE concept_id=?',[request.to_month,meeting.concept_id]);
    for(const invoiceId of affected) await db.query('CALL sp_update_invoice_total(?)',[invoiceId]);
    await db.query(`INSERT INTO financial_audit_log (system_user_id,action,entity_type,entity_id,reason,before_json,after_json)
      VALUES (?,'MEETING_MONTH_CORRECTED','meeting',?,?,?,?)`,[actor,id,reason,
      JSON.stringify({application_month:meeting.application_month}),JSON.stringify({...summary,moved})]);
    await db.commit();
    return summary;
  } catch(error) {await db.rollback();throw error;} finally {db.release();}
}
module.exports={correctMeetingMonth};
