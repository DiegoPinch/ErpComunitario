const crypto = require('node:crypto');
const pool = require('../config/db');
const { money } = require('../utils/accountingRules');
const { fail } = require('../utils/membership');
const { lockFinancialLedger, assertAccountingDateOpen } = require('../utils/periodLock');

async function getDebtors() {
  const [rows] = await pool.query(`SELECT user_id,first_name,last_name,national_id,status,is_historical_debtor,
    CONCAT('DH-',user_id) AS debtor_code FROM users ORDER BY last_name,first_name,user_id`);
  return rows;
}

async function createHistoricalDebt(input, actor) {
  const firstName = String(input.first_name || '').trim();
  const lastName = String(input.last_name || '').trim();
  const nationalId = String(input.national_id || '').trim() || null;
  const reference = String(input.reference || '').trim();
  const description = String(input.description || '').trim();
  const month = String(input.start_month || '').trim() || null;
  const amount = money(input.total_amount, 'Saldo pendiente');
  const key = String(input.idempotency_key || '');
  if (!actor) throw fail('Responsable requerido', 401);
  if (!firstName || !lastName || firstName.length > 100 || lastName.length > 100) throw fail('Ingrese nombres y apellidos de hasta 100 caracteres', 400);
  if (nationalId && !/^\d{10}$/.test(nationalId)) throw fail('La cédula debe tener 10 dígitos o dejarse vacía', 400);
  if (!description || description.length > 255 || reference.length > 255) throw fail('Indique un concepto y una referencia de hasta 255 caracteres cada uno', 400);
  if (amount <= 0) throw fail('El saldo pendiente debe ser mayor que cero', 400);
  if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw fail('Período inválido', 400);
  if (!/^[\da-f-]{36}$/i.test(key)) throw fail('Identificador de solicitud inválido', 400);
  const payload = { firstName, lastName, nationalId, reference, description, month, amount, actor };
  const hash = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    await lockFinancialLedger(db);
    const [[existingRequest]] = await db.query('SELECT * FROM historical_debt_requests WHERE request_key=?', [key]);
    if (existingRequest) {
      if (existingRequest.request_hash !== hash) throw fail('La solicitud ya se utilizó con otros datos. Actualice el listado.');
      await db.commit();
      return { id: existingRequest.agreement_id, user_id: existingRequest.user_id, debtor_code: 'DH-' + existingRequest.user_id };
    }
    await assertAccountingDateOpen(db, new Date());
    const [duplicates] = await db.query(`SELECT user_id FROM users WHERE
      (? IS NOT NULL AND national_id=?) OR (? IS NULL AND TRIM(first_name)=? AND TRIM(last_name)=?) LIMIT 1`,
      [nationalId, nationalId, nationalId, firstName, lastName]);
    if (duplicates.length) throw fail('Esta persona ya está registrada. Selecciónela en «Persona registrada» para agregar su deuda.');
    const [user] = await db.query(`INSERT INTO users
      (national_id,first_name,last_name,status,exempt_from_fines,is_historical_debtor)
      VALUES (?,?,?,FALSE,FALSE,TRUE)`, [nationalId, firstName, lastName]);
    const [debt] = await db.query(`INSERT INTO payment_agreements
      (user_id,description,total_amount,remaining_amount,start_month,status)
      VALUES (?,?,?,?,?,'active')`, [user.insertId, description, amount, amount, month]);
    await db.query(`INSERT INTO historical_debt_requests(request_key,request_hash,user_id,agreement_id)
      VALUES (?,?,?,?)`, [key, hash, user.insertId, debt.insertId]);
    await db.query(`INSERT INTO financial_audit_log(system_user_id,action,entity_type,entity_id,reason,after_json)
      VALUES (?,'HISTORICAL_DEBT_CREATED','payment_agreement',?,?,?)`,
      [actor, debt.insertId, reference || 'Registro de saldo histórico', JSON.stringify({ ...payload, user_id: user.insertId, debtor_code: 'DH-' + user.insertId })]);
    await db.commit();
    return { id: debt.insertId, user_id: user.insertId, debtor_code: 'DH-' + user.insertId };
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    db.release();
  }
}

module.exports = { getDebtors, createHistoricalDebt };
