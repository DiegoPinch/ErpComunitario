const pool = require('../config/db');

// Obtener asignaciones de un usuario con datos enriquecidos (Historial Completo)
const getAssignmentsByUser = async (userId) => {
  const query = `
    SELECT 
      mh.history_id as assignment_id,
      mh.meter_id,
      mh.user_id,
      mh.assignment_date,
      mh.removal_date,
      mh.assigned,
      m.code as meter_code,
      m.type as meter_type,
      CONCAT(u.first_name, ' ', u.last_name) as user_name
    FROM meter_history mh
    INNER JOIN meters m ON mh.meter_id = m.meter_id
    INNER JOIN users u ON mh.user_id = u.user_id
    WHERE mh.user_id = ?
    ORDER BY mh.assigned DESC, mh.assignment_date DESC
  `;
  const [rows] = await pool.query(query, [userId]);
  return rows;
};

// Obtener medidores disponibles para asignar
const getAvailableMeters = async () => {
  const query = `
    SELECT 
      m.meter_id,
      m.code,
      m.type,
      m.initial_reading,
      COALESCE((SELECT r.current_reading FROM readings r WHERE r.meter_id=m.meter_id ORDER BY month_year DESC,reading_id DESC LIMIT 1),m.initial_reading) AS delivery_reading,
      m.installation_date,
      m.active
    FROM meters m
    WHERE m.active = TRUE
    AND NOT EXISTS (
      SELECT 1 
      FROM meter_history mh 
      WHERE mh.meter_id = m.meter_id 
      AND mh.assigned = TRUE
    )
    ORDER BY m.code ASC
  `;
  const [rows] = await pool.query(query);
  return rows;
};


const {lockFinancialLedger,assertAccountingDateOpen}=require('../utils/periodLock');
const {assertActive,fail,today}=require('../utils/membership');
const isMeterAssigned=async meterId=>(await pool.query('SELECT history_id FROM meter_history WHERE meter_id=? AND assigned=1',[meterId]))[0].length>0;

async function assign(db,data,actor) {
  await assertAccountingDateOpen(db,today());
  await assertActive(db,data.user_id,today().slice(0,7));
  const date=typeof data.assignment_date==='string'?data.assignment_date.slice(0,10):today();
  if(date!==today()) throw fail('Las nuevas asignaciones se registran con fecha de hoy. No se reasigna servicio retroactivamente.');
  const [[meter]]=await db.query('SELECT * FROM meters WHERE meter_id=? FOR UPDATE',[data.meter_id]);
  if(!meter || !meter.active) throw fail('Medidor inexistente o inactivo');
  const [conflicts]=await db.query(`SELECT mh.history_id FROM meter_history mh JOIN meters m ON m.meter_id=mh.meter_id
    WHERE mh.assigned=1 AND (mh.meter_id=? OR (mh.user_id=? AND m.type=?))`,[meter.meter_id,data.user_id,meter.type]);
  if(conflicts.length) throw fail('El medidor ya está asignado o el socio ya tiene un medidor de ese tipo.');
  const [current]=await db.query('SELECT reading_id FROM readings WHERE meter_id=? AND month_year>=? LIMIT 1',[meter.meter_id,date.slice(0,7)]);
  if(current.length) throw fail('Este medidor tiene lecturas en el mes actual o uno posterior. Use otro medidor o espere al siguiente mes para reasignarlo sin mezclar consumos.');
  const [[last]]=await db.query('SELECT current_reading FROM readings WHERE meter_id=? ORDER BY month_year DESC,reading_id DESC LIMIT 1',[meter.meter_id]);
  const minimum=Number(last?.current_reading ?? meter.initial_reading);
  const opening=Number(data.opening_reading);
  if(data.opening_reading===undefined || data.opening_reading===null || !Number.isInteger(opening) || opening<minimum) throw fail('Indique la lectura de entrega del medidor; debe ser entera y al menos '+minimum,400);
  const [result]=await db.query('INSERT INTO meter_history(meter_id,user_id,assignment_date,assigned,opening_reading) VALUES (?,?,?,1,?)',[meter.meter_id,data.user_id,date,opening]);
  if(actor) await db.query(`INSERT INTO financial_audit_log(system_user_id,action,entity_type,entity_id,after_json)
    VALUES (?,'METER_ASSIGNED','meter_history',?,?)`,[actor,result.insertId,JSON.stringify({user_id:data.user_id,meter_id:meter.meter_id,date,opening_reading:opening})]);
  return result.insertId;
}
async function createMeterHistoryWithValidation(data,actor) {
  const db=await pool.getConnection();
  try {await db.beginTransaction();await lockFinancialLedger(db);const id=await assign(db,data,actor);await db.commit();return id;}
  catch(e){await db.rollback();throw e;}finally{db.release();}
}
async function createAndAssignMeter(data,actor) {
  const db=await pool.getConnection();
  try {
    await db.beginTransaction();await lockFinancialLedger(db);await assertActive(db,data.user_id);
    if(!Number.isInteger(Number(data.initial_reading)) || Number(data.initial_reading)<0) throw fail('Lectura inicial inválida',400);
    const [r]=await db.query('INSERT INTO meters(code,type,initial_reading,installation_date,active) VALUES (?,?,?,?,TRUE)',
      [data.code,data.type,Number(data.initial_reading),data.installation_date || today()]);
    await assign(db,{...data,meter_id:r.insertId,opening_reading:Number(data.initial_reading)},actor);
    await db.commit();return r.insertId;
  }catch(e){await db.rollback();throw e;}finally{db.release();}
}
async function removeAssignment(id,actor,reason) {
  if(String(reason || '').trim().length<5) throw fail('Indique un motivo de retiro del medidor',400);
  const db=await pool.getConnection();
  try {
    await db.beginTransaction();await lockFinancialLedger(db);
    await assertAccountingDateOpen(db,today());
    const [[assignment]]=await db.query('SELECT mh.*,u.status FROM meter_history mh JOIN users u ON u.user_id=mh.user_id WHERE history_id=? AND assigned=1 FOR UPDATE',[id]);
    if(!assignment) {await db.rollback();return 0;}
    if(assignment.status) {
      const [[reading]]=await db.query('SELECT r.reading_id FROM readings r JOIN invoices i ON i.invoice_id=r.invoice_id WHERE r.meter_id=? AND r.month_year=? AND i.user_id=?',
        [assignment.meter_id,today().slice(0,7),assignment.user_id]);
      if(!reading) throw fail('Registre primero la lectura final del mes para retirar este medidor.');
    }
    await db.query('UPDATE meter_history SET assigned=0,removal_date=? WHERE history_id=?',[today(),id]);
    await db.query(`INSERT INTO financial_audit_log(system_user_id,action,entity_type,entity_id,reason,before_json,after_json)
      VALUES (?,'METER_REMOVED','meter_history',?,?,?,?)`,[actor,id,String(reason).trim().slice(0,255),JSON.stringify(assignment),JSON.stringify({assigned:false,date:today()})]);
    await db.commit();return 1;
  }catch(e){await db.rollback();throw e;}finally{db.release();}
}
module.exports={getAssignmentsByUser,getAvailableMeters,isMeterAssigned,removeAssignment,createMeterHistoryWithValidation,createAndAssignMeter};
