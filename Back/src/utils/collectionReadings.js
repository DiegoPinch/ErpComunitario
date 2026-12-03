// Require readings for assignments valid at the end of EACH invoice's month.
// A meter removed earlier that month must not block its replacement's invoice.
// Keep historical dates: today's active assignments do not describe old invoices.
// The removal date ends the assignment; it is no longer assigned at that day's end.
async function assertCollectionReadings(db, invoiceIds) {
  if (!invoiceIds.length) return;
  const [missing] = await db.query(`SELECT DISTINCT i.invoice_id,i.billing_month,mh.meter_id,m.type
    FROM invoices i JOIN meter_history mh ON mh.user_id=i.user_id
      AND mh.assignment_date<=LAST_DAY(CONCAT(i.billing_month,'-01'))
      AND (mh.removal_date>LAST_DAY(CONCAT(i.billing_month,'-01')) OR (mh.removal_date IS NULL AND mh.assigned=1))
    JOIN meters m ON m.meter_id=mh.meter_id
    WHERE i.invoice_id IN (?) AND i.invoice_type='water'
      AND NOT EXISTS(SELECT 1 FROM readings r WHERE r.invoice_id=i.invoice_id
        AND r.meter_id=mh.meter_id AND r.month_year=i.billing_month)
    ORDER BY i.billing_month,i.invoice_id,mh.meter_id`,[invoiceIds]);
  if (missing.length) {
    const details=missing.slice(0,6).map(r=>`factura #${r.invoice_id} (${r.billing_month}, ${r.type === 'riego' ? 'riego' : 'consumo'})`).join('; ');
    throw Object.assign(new Error(`No se puede cobrar: faltan lecturas de agua en ${details}${missing.length>6 ? ` y ${missing.length-6} medidores más` : ''}. Registre todas las lecturas de esos meses en Lecturas y vuelva a revisar el cobro. No se registró ningún pago.`),{status:409});
  }
}
module.exports={assertCollectionReadings};
