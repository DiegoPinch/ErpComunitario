const pool = require('../config/db');
const {lockFinancialLedger}=require('../utils/periodLock');
const {fail}=require('../utils/membership');

const getAllMeters = async () => {
  const query = `
    SELECT 
      m.*,
      EXISTS (
        SELECT 1 FROM meter_history mh 
        WHERE mh.meter_id = m.meter_id AND mh.assigned = TRUE
      ) as is_assigned
    FROM meters m
  `;
  const [rows] = await pool.query(query);
  return rows;
};

const getMeterById = async (id) => {
  const [rows] = await pool.query('SELECT * FROM meters WHERE meter_id = ?', [id]);
  return rows[0];
};

const existsCode = async (code, excludeId = null) => {
  let query = 'SELECT * FROM meters WHERE code = ?';
  const params = [code];
  if (excludeId) {
    query += ' AND meter_id != ?';
    params.push(excludeId);
  }
  const [rows] = await pool.query(query, params);
  return rows.length > 0;
};

const createMeter = async (meter) => {
  const { code, type, initial_reading, installation_date, active } = meter;
  const exists = await existsCode(code);
  if (exists) throw new Error('Código de medidor ya registrado');
  const [result] = await pool.query(
    `INSERT INTO meters (code, type, initial_reading, installation_date, active)
     VALUES (?, ?, ?, ?, ?)`,
    [code, type, initial_reading ?? 0, installation_date ?? null, active ?? true]
  );
  return result.insertId;
};

const updateMeter = async (id, meter) => {
  const { code, type, initial_reading, installation_date, active } = meter;
  const db=await pool.getConnection();
  try {
    await db.beginTransaction();await lockFinancialLedger(db);
    const [[current]]=await db.query('SELECT * FROM meters WHERE meter_id=? FOR UPDATE',[id]);
    if(!current) throw fail('Medidor no encontrado',404);
    const [[assigned]]=await db.query('SELECT history_id FROM meter_history WHERE meter_id=? AND assigned=1 LIMIT 1',[id]);
    if(assigned && !Number(active)) throw fail('Retire la asignación con su lectura final antes de desactivar el medidor.');
    const [[history]]=await db.query('SELECT history_id FROM meter_history WHERE meter_id=? LIMIT 1',[id]);
    if(history && (type!==current.type || Number(initial_reading)!==Number(current.initial_reading))) throw fail('Un medidor con historial conserva su tipo y lectura inicial. Para sustituirlo, retire su asignación y vincule otro.');
    const [result] = await db.query(
    `UPDATE meters SET code=?, type=?, initial_reading=?, installation_date=?, active=?
     WHERE meter_id=?`,
    [code, type, initial_reading, installation_date, active, id]
  );
    await db.commit();return result.affectedRows;
  }catch(e){await db.rollback();throw e;}finally{db.release();}
};

const deleteMeter = async (id) => {
  const db=await pool.getConnection();
  try {
    await db.beginTransaction();await lockFinancialLedger(db);
    const [[used]]=await db.query(`SELECT meter_id FROM meters WHERE meter_id=? AND
      (EXISTS(SELECT 1 FROM meter_history WHERE meter_id=?) OR EXISTS(SELECT 1 FROM readings WHERE meter_id=?))`,[id,id,id]);
    if(used) throw fail('El medidor tiene historial y no se elimina. Retire su asignación y luego desactívelo.');
    const [result]=await db.query('DELETE FROM meters WHERE meter_id=?',[id]);
    await db.commit();return result.affectedRows;
  }catch(e){await db.rollback();throw e;}finally{db.release();}
};

module.exports = {
  getAllMeters,
  getMeterById,
  createMeter,
  updateMeter,
  deleteMeter,
};
