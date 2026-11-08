const crypto=require('node:crypto');
const pool=require('../config/db');
const {fail,today,debtSummary}=require('../utils/membership');
const {lockFinancialLedger,assertAccountingDateOpen}=require('../utils/periodLock');
const {withdrawalPolicy,meterClosure}=require('../utils/withdrawalPolicy');

async function detail(db,id) {
  const [[user]]=await db.query('SELECT user_id,national_id,first_name,last_name,status FROM users WHERE user_id=?',[id]);
  if(!user) throw fail('Socio no encontrado',404);
  const date=today(),month=date.slice(0,7);
  const closure_policy=withdrawalPolicy(date);
  const [meters]=await db.query(`SELECT mh.history_id,mh.meter_id,mh.assignment_date,mh.opening_reading,m.code,m.type,
    DATE_FORMAT(mh.assignment_date,'%Y-%m') AS assignment_month,
    (SELECT r.current_reading FROM readings r WHERE r.meter_id=m.meter_id ORDER BY r.month_year DESC,r.reading_id DESC LIMIT 1) AS last_reading
    FROM meter_history mh JOIN meters m ON m.meter_id=mh.meter_id WHERE mh.user_id=? AND mh.assigned=1 ORDER BY mh.history_id`,[id]);
  const [readings]=await db.query(`SELECT r.reading_id,r.meter_id,r.month_year,r.current_reading,r.amount
    FROM readings r JOIN invoices i ON i.invoice_id=r.invoice_id
    WHERE i.user_id=? AND i.status<>'cancelled' AND r.month_year IN (?,?) ORDER BY r.reading_id DESC`,
    [id,closure_policy.previous_month,month]);
  for(const meter of meters) Object.assign(meter,meterClosure(closure_policy,meter,readings));
  const debt=await debtSummary(db,id);
  const advance_balance=await require('./advancesModel').balance(db,id);
  const [periods]=await db.query('SELECT * FROM user_service_periods WHERE user_id=? ORDER BY period_id DESC',[id]);
  const [history]=await db.query(`SELECT audit_id,action,reason,after_json,occurred_at FROM financial_audit_log
    WHERE entity_type='user' AND entity_id=? AND action IN ('USER_WITHDRAWN','USER_REJOINED') ORDER BY audit_id DESC`,[id]);
  const blockers=[];
  if(user.status) for(const meter of meters.filter(m=>m.final_reading===null)) blockers.push(`Registre la lectura final de ${meter.closing_month} para ${meter.type} (${meter.code}) antes de confirmar el retiro.`);
  if(debt.invoices.some(i=>i.invoice_type==='water' && i.billing_month>month)) blockers.push('Hay facturas de agua de meses futuros. Revise esos cargos antes del retiro.');
  return {user,date,month,closure_policy,meters,debt,advance_balance,periods,history,blockers};
}
const getLifecycle=async id=>{
  const db=await pool.getConnection();
  try {await db.beginTransaction();const result=await detail(db,id);await db.commit();return result;}
  catch(e){await db.rollback();throw e;}finally{db.release();}
};
async function transition(id,action,request,actor,preview=false) {
  if(!Number.isSafeInteger(Number(id)) || Number(id)<=0) throw fail('Socio inválido',400);
  if(!['withdraw','rejoin'].includes(action)) throw fail('Operación inválida',400);
  if(!actor) throw fail('Responsable requerido',401);
  const reason=String(request.reason || '').trim();
  if(reason.length<5 || reason.length>255) throw fail('Indique un motivo entre 5 y 255 caracteres',400);
  const db=await pool.getConnection();
  try {
    await db.beginTransaction();await lockFinancialLedger(db);
    const state=await detail(db,id);
    if(action==='rejoin' && state.user.status) throw fail('El socio ya está activo. Actualice el listado.');
    if(action==='rejoin' && !state.user.national_id) throw fail('Complete la identificación de esta persona antes de activar su servicio.');
    if(action==='withdraw' && !state.user.status && !state.meters.length) throw fail('El retiro ya está registrado. Actualice el listado.');
    if(action==='withdraw' && state.user.status && state.blockers.length) throw fail(state.blockers.join(' '));
    if(action==='rejoin' && state.meters.length) throw fail('El socio retirado conserva asignaciones antiguas. Regularice primero su retiro para no reactivar medidores por accidente.');
    await assertAccountingDateOpen(db,state.date);
    const token=crypto.createHash('sha256').update(JSON.stringify({action,reason,state})).digest('hex');
    if(preview) {await db.rollback();return {...state,token};}
    if(request.token!==token) throw fail('Cambió el saldo, la lectura o el estado del socio. Revise nuevamente antes de confirmar.');
    if(request.acknowledged!==true) throw fail('Confirme que revisó los saldos y lecturas antes de continuar',400);
    if(action==='withdraw') {
      await db.query('UPDATE meter_history SET assigned=0,removal_date=? WHERE user_id=? AND assigned=1',[state.date,id]);
      await db.query('UPDATE user_service_periods SET end_date=?,end_reason=?,closed_by=? WHERE user_id=? AND end_date IS NULL',[state.date,reason,actor,id]);
      await db.query('UPDATE users SET status=FALSE WHERE user_id=?',[id]);
    } else {
      await db.query('INSERT INTO user_service_periods(user_id,start_date,start_reason,opened_by) VALUES (?,?,?,?)',[id,state.date,reason,actor]);
      await db.query('UPDATE users SET status=TRUE WHERE user_id=?',[id]);
    }
    await db.query(`INSERT INTO financial_audit_log(system_user_id,action,entity_type,entity_id,reason,before_json,after_json)
      VALUES (?,?,'user',?,?,?,?)`,[actor,action==='withdraw'?'USER_WITHDRAWN':'USER_REJOINED',id,reason,
      JSON.stringify({status:state.user.status,meters:state.meters}),JSON.stringify({date:state.date,status:action==='rejoin',debt:state.debt,meters_closed:action==='withdraw'?state.meters.length:0,
        ...(action==='withdraw'?{closure_policy:state.closure_policy,meter_closures:state.meters}: {})})]);
    await db.commit();return {user_id:Number(id),status:action==='rejoin',date:state.date,debt:state.debt.total};
  }catch(e){await db.rollback();throw e;}finally{db.release();}
}
async function retiredUsers() {
  const [users]=await pool.query(`SELECT u.user_id,u.national_id,u.first_name,u.last_name,
    (SELECT MAX(end_date) FROM user_service_periods p WHERE p.user_id=u.user_id) AS withdrawal_date,
    (SELECT COUNT(*) FROM meter_history mh WHERE mh.user_id=u.user_id AND mh.assigned=1) AS assignments_to_close
    FROM users u WHERE u.status=FALSE ORDER BY u.last_name,u.first_name`);
  for(const user of users) user.debt=(await debtSummary(pool,user.user_id)).total;
  return users;
}
module.exports={getLifecycle,transition,retiredUsers};
