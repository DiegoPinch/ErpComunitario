const pool=require('../config/db');
const {lockFinancialLedger}=require('../utils/periodLock');
const {fail,today}=require('../utils/membership');
const getAllUsers=async()=> (await pool.query('SELECT * FROM users WHERE status=TRUE ORDER BY (national_id REGEXP "^[A-Za-z]") ASC,last_name,first_name'))[0];
const getUserById=async id=> (await pool.query('SELECT * FROM users WHERE user_id=?',[id]))[0][0];
async function duplicate(db,user,id=0) {
  const [[existing]]=await db.query('SELECT user_id,status FROM users WHERE (national_id=? OR (?<>\'\' AND email=?)) AND user_id<>? LIMIT 1',
    [user.national_id,user.email || '',user.email || '',id]);
  if(existing) throw fail(existing.status?'Cédula o correo ya registrado.':'El socio ya existe y está retirado. Use Retirados / Reingreso para conservar su deuda e historial.');
}
async function createUser(user,actor=null) {
  if(!String(user.national_id || '').trim()) throw fail('La identificación es obligatoria para dar de alta un socio. Para deudas antiguas use Deudor histórico.',400);
  if(user.status!==undefined && ![true,1].includes(user.status)) throw fail('Cree el socio activo y registre su retiro desde la opción correspondiente.',400);
  const db=await pool.getConnection();
  try {
    await db.beginTransaction();await lockFinancialLedger(db);await duplicate(db,user);
    const date=user.registration_date || today();
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date) || date>today()) throw fail('Fecha de alta inválida',400);
    const [r]=await db.query('INSERT INTO users(national_id,first_name,last_name,address,phone,email,registration_date,status,exempt_from_fines) VALUES (?,?,?,?,?,?,?,TRUE,?)',
      [user.national_id,user.first_name,user.last_name,user.address || '',user.phone || '',user.email || null,date,user.exempt_from_fines || false]);
    await db.query('INSERT INTO user_service_periods(user_id,start_date,start_reason,opened_by) VALUES (?,?,?,?)',[r.insertId,date,'Alta de socio',actor]);
    await db.commit();return r.insertId;
  }catch(e){await db.rollback();throw e;}finally{db.release();}
}
async function updateUser(id,user) {
  const db=await pool.getConnection();
  try {
    await db.beginTransaction();await lockFinancialLedger(db);
    const [[current]]=await db.query('SELECT * FROM users WHERE user_id=? FOR UPDATE',[id]);
    if(!current) throw fail('Socio no encontrado',404);
    if(!String(user.national_id || '').trim() && !current.is_historical_debtor) throw fail('La identificación del socio es obligatoria',400);
    if(user.status!==undefined && Number(user.status)!==Number(current.status)) throw fail('Use Registrar retiro o Reingreso para cambiar el estado del socio.');
    if(user.registration_date && String(user.registration_date).slice(0,10)!==new Date(current.registration_date).toISOString().slice(0,10)) throw fail('La fecha de alta conserva el historial. No se modifica al editar los datos personales.');
    await duplicate(db,user,Number(id));
    const [r]=await db.query('UPDATE users SET national_id=?,first_name=?,last_name=?,address=?,phone=?,email=?,exempt_from_fines=? WHERE user_id=?',
      [user.national_id,user.first_name,user.last_name,user.address || '',user.phone || '',user.email || null,user.exempt_from_fines ?? current.exempt_from_fines,id]);
    await db.commit();return r.affectedRows;
  }catch(e){await db.rollback();throw e;}finally{db.release();}
}
const deleteUser=async()=>{throw fail('No se elimina el historial del socio. Use Registrar retiro, revise sus saldos y confirme la baja.');};
module.exports={getAllUsers,getUserById,createUser,updateUser,deleteUser};
