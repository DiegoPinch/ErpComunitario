// For receivables/settled invoices only. Cash reports must keep using payments:
// advance money already entered cash/bank on the deposit date.
const invoiceSettlements=`(SELECT invoice_id,invoice_amount,payment_date,status COLLATE utf8mb4_general_ci status FROM payments
  UNION ALL SELECT ai.invoice_id,ai.amount,a.occurred_at,a.status COLLATE utf8mb4_general_ci
  FROM advance_invoice_items ai JOIN member_advances a ON a.entry_id=ai.entry_id)`;
module.exports={invoiceSettlements};
