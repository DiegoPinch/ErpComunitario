// Read metadata instead of assuming that a deployment migration has run.
const readSchema = async db => {
  const [rows] = await db.query(
    'SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.columns WHERE TABLE_SCHEMA=DATABASE()'
  );
  const columns = new Set(rows.map(row => `${row.TABLE_NAME}.${row.COLUMN_NAME}`));
  return { has: (table, column) => columns.has(`${table}.${column}`) };
};

const assertAccountingSchema = async db => {
  const schema = await readSchema(db);
  const required = {
    payment_collections: ['collection_id', 'idempotency_key', 'total_due', 'amount_tendered', 'change_amount', 'status'],
    financial_audit_log: ['audit_id', 'action', 'before_json', 'after_json'],
    accounting_ledger_lock: ['lock_id'],
    payments: ['collection_id', 'status', 'voided_at', 'voided_by', 'void_reason'],
    debt_payments: ['collection_id', 'status', 'voided_at', 'voided_by', 'void_reason'],
    expenses: ['status', 'voided_at', 'voided_by', 'void_reason'],
    other_incomes: ['status', 'voided_at', 'voided_by', 'void_reason'],
    invoice_concept: ['amount_snapshot', 'description_snapshot', 'concept_type_snapshot', 'agreement_id'],
    accounting_periods: ['previous_balance', 'snapshot_json', 'integrity_hash', 'closed_at']
  };
  const missing = Object.entries(required).flatMap(([table, columns]) =>
    columns.filter(column => !schema.has(table, column)).map(column => `${table}.${column}`));
  if (missing.length) throw new Error(`Migración contable pendiente. Consulte Back/ACCOUNTING_DEPLOYMENT.md. Faltan: ${missing.join(', ')}`);
  const [locks] = await db.query('SELECT lock_id FROM accounting_ledger_lock WHERE lock_id=1');
  if (!locks.length) throw new Error('Migración contable incompleta: falta la fila de accounting_ledger_lock');
};

module.exports = { readSchema, assertAccountingSchema };
module.exports.assertHistoricalDebtorsSchema=async db=>{
  const schema=await readSchema(db);
  const [[document]]=await db.query("SELECT IS_NULLABLE FROM information_schema.columns WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='users' AND COLUMN_NAME='national_id'");
  if(!schema.has('users','is_historical_debtor') || !schema.has('historical_debt_requests','request_hash') || document?.IS_NULLABLE!=='YES') {
    throw new Error('Migración de deudores históricos pendiente: ejecute scripts/run-historical-debtors-migration.js --database=NOMBRE --apply');
  }
};
module.exports.assertAdvancesSchema=async db=>{
  const schema=await readSchema(db);
  if(!schema.has('member_advances','snapshot_json')||!schema.has('advance_invoice_items','amount')||
    !schema.has('other_incomes','advance_entry_id')||!schema.has('expenses','advance_entry_id')||!schema.has('advance_concept_items','amount'))
    throw new Error('Migración de anticipos pendiente: ejecute scripts/run-advances-migration.js --database=NOMBRE --apply');
};
module.exports.assertAttendanceLateSchema=async db=>{
  const schema=await readSchema(db);
  const [[column]]=await db.query(`SELECT COLUMN_TYPE FROM information_schema.columns
    WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='attendance' AND COLUMN_NAME='attended'`);
  if(!schema.has('meetings','late_fine_amount') || !schema.has('fine_configurations','late_amount') || !column?.COLUMN_TYPE.includes("'late'")) {
    throw new Error('Migración de atrasos pendiente: ejecute scripts/run-attendance-late-migration.js --database=NOMBRE --apply');
  }
};
module.exports.assertMembershipSchema=async db=>{
  const schema=await readSchema(db);
  if(!schema.has('user_service_periods','start_date') || !schema.has('meter_history','opening_reading')) {
    throw new Error('Migración de socios pendiente: ejecute scripts/run-membership-migration.js --database=NOMBRE --apply');
  }
  for(const name of ['sp_record_reading_and_invoice','sp_apply_global_concept']) {
    const [[routine]]=await db.query('SHOW CREATE PROCEDURE '+name);
    if(!routine['Create Procedure'].includes('membership_lifecycle_v1')) throw new Error('Rutina sin protección de retiro: reaplique run-membership-migration.js después de la migración contable');
  }
};
