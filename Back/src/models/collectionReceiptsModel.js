const pool = require('../config/db');
const { money } = require('../utils/accountingRules');
const invalid = (message, status = 409) => Object.assign(new Error(message), { status });

const assertReceiptTotals = receipt => {
  const allocated = money(receipt.items.reduce((sum, item) => sum + money(item.amount), 0));
  if (!receipt.items.length || allocated !== money(receipt.total_due) ||
      money(receipt.net_received) !== allocated ||
      money(receipt.amount_tendered - receipt.change_amount) !== allocated) {
    throw invalid('El recibo no concilia con el cobro registrado; revise la operación');
  }
};

// Se usa dentro de la transacción de cobro para congelar TODO el comprobante.
const readCollectionReceipt = async (connection, collectionId, useSnapshot = true) => {
  const id = Number(collectionId);
  if (!Number.isSafeInteger(id) || id <= 0) throw invalid('Número de cobro inválido', 400);
  const [[header]] = await connection.query(`SELECT pc.*, CONCAT_WS(' ',u.first_name,u.last_name) AS customer,
    u.national_id, ba.bank_name, ba.account_number
    FROM payment_collections pc JOIN users u ON u.user_id=pc.user_id
    LEFT JOIN bank_accounts ba ON ba.account_id=pc.account_id WHERE pc.collection_id=?`, [id]);
  if (!header) throw invalid('Cobro no encontrado', 404);
  const [payments] = await connection.query(`SELECT p.payment_id, p.invoice_id, p.invoice_amount AS amount,
    p.status, i.total_amount, i.billing_month, i.invoice_type FROM payments p JOIN invoices i ON i.invoice_id=p.invoice_id
    WHERE p.collection_id=? ORDER BY i.billing_month,p.invoice_id`, [id]);
  const [debts] = await connection.query(`SELECT dp.debt_payment_id, dp.agreement_id, dp.amount_paid AS amount,
    dp.status, pa.description FROM debt_payments dp JOIN payment_agreements pa ON pa.agreement_id=dp.agreement_id
    WHERE dp.collection_id=? ORDER BY dp.debt_payment_id`, [id]);
  let snapshot;
  if (useSnapshot) {
    const [[audit]] = await connection.query(`SELECT after_json FROM financial_audit_log
      WHERE action='COLLECTION_POSTED' AND entity_type='payment_collection' AND entity_id=? ORDER BY audit_id LIMIT 1`, [id]);
    const data = typeof audit?.after_json === 'string' ? JSON.parse(audit.after_json) : audit?.after_json;
    snapshot = data?.receipt_snapshot;
  }
  let items;
  if (snapshot) {
    if (snapshot.version !== 1 || snapshot.collection_id !== id) throw invalid('Comprobante guardado inválido');
    items = snapshot.items.map(item => ({ ...item }));
    const current = new Map([
      ...payments.map(p => [`F-${p.payment_id}`,p]), ...debts.map(d => [`D-${d.debt_payment_id}`,d])
    ]);
    if (items.length !== current.size) throw invalid('El comprobante guardado no coincide con sus movimientos');
    for (const item of items) {
      const movement = current.get(item.key);
      if (!movement || money(movement.amount) !== money(item.amount)) throw invalid('El comprobante guardado no coincide con sus movimientos');
      item.status = movement.status;
      current.delete(item.key);
    }
    // Los primeros comprobantes guardaban el código, pero no el tipo del medidor.
    // Completar solo esa etiqueta al reimprimir; conservar lecturas e importes guardados.
    const missingTypes = items.flatMap(item => item.readings || []).filter(r => !r.meter_type && r.code);
    if (missingTypes.length) {
      const [meters] = await connection.query('SELECT code,type FROM meters WHERE code IN (?)',
        [[...new Set(missingTypes.map(r => r.code))]]);
      const types = new Map(meters.map(m => [m.code,m.type]));
      items = items.map(item => ({...item,readings:(item.readings || []).map(r =>
        ({...r,meter_type:r.meter_type || types.get(r.code)}))}));
    }
  } else {
    const ids = payments.map(p => p.invoice_id);
    const [readings] = ids.length ? await connection.query(`SELECT r.invoice_id, m.code, m.type AS meter_type,
      r.previous_reading,r.current_reading,r.consumption,r.amount FROM readings r
      LEFT JOIN meters m ON m.meter_id=r.meter_id WHERE r.invoice_id IN (?) ORDER BY r.invoice_id,r.reading_id`, [ids]) : [[]];
    const [concepts] = ids.length ? await connection.query(`SELECT ic.invoice_id,
      COALESCE(ic.description_snapshot,ac.description) AS description,
      COALESCE(ic.amount_snapshot,ac.amount) AS amount FROM invoice_concept ic
      JOIN additional_concepts ac ON ac.concept_id=ic.concept_id WHERE ic.invoice_id IN (?)`, [ids]) : [[]];
    items = payments.map(p => ({
      key:`F-${p.payment_id}`,kind:'invoice',document_id:p.invoice_id,month:p.billing_month,
      invoice_total:money(p.total_amount),previously_paid:money(p.total_amount-p.amount),
      description:`Factura #${p.invoice_id}`,amount:money(p.amount),status:p.status,
      readings:readings.filter(r=>Number(r.invoice_id)===Number(p.invoice_id)),
      concepts:concepts.filter(c=>Number(c.invoice_id)===Number(p.invoice_id))
    })).concat(debts.map(d => ({
      key:`D-${d.debt_payment_id}`,kind:'debt',document_id:d.agreement_id,
      description:d.description,amount:money(d.amount),status:d.status,readings:[],concepts:[]
    })));
  }
  const receipt = {
    version:1, collection_id:id, customer:snapshot?.customer ?? header.customer,
    national_id:snapshot ? snapshot.national_id : header.national_id,
    debtor_code:snapshot?.debtor_code || (!header.national_id ? 'DH-'+header.user_id : null), payment_date:header.payment_date,
    payment_method:header.payment_method, bank_name:snapshot?.bank_name ?? header.bank_name,
    account_number:snapshot?.account_number ?? header.account_number, reference_number:header.reference_number,
    total_due:money(header.total_due), amount_tendered:money(header.amount_tendered),
    change_amount:money(header.change_amount), net_received:money(header.net_received),
    status:header.status, items
  };
  assertReceiptTotals(receipt);
  return receipt;
};

const getCollectionReceipt = async id => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const receipt = await readCollectionReceipt(connection,id);
    await connection.commit();
    return receipt;
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
};

const getUserCollections = async userId => {
  const id = Number(userId);
  if (!Number.isSafeInteger(id) || id <= 0) throw invalid('Usuario inválido',400);
  const [rows] = await pool.query(`SELECT collection_id,payment_date,total_due,payment_method,status,
    (SELECT COUNT(*) FROM payments p WHERE p.collection_id=pc.collection_id) AS invoice_count,
    (SELECT COUNT(*) FROM debt_payments dp WHERE dp.collection_id=pc.collection_id) AS debt_count
    FROM payment_collections pc WHERE user_id=? ORDER BY payment_date DESC,collection_id DESC`,[id]);
  return rows;
};

module.exports = { readCollectionReceipt,getCollectionReceipt,getUserCollections,assertReceiptTotals };
