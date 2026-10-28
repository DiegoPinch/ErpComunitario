require('dotenv').config({quiet:true});
const pool=require('../src/config/db');
const {migrateAdvances}=require('../src/utils/advanceSchema');
async function financialFingerprint(){
  const checks=[['invoices','total_amount'],['payments','invoice_amount'],['debt_payments','amount_paid'],
    ['other_incomes','amount'],['expenses','amount'],['payment_agreements','remaining_amount'],['readings','amount']];
  const values=[];
  for(const [table,column] of checks)values.push((await pool.query(`SELECT COUNT(*) count,COALESCE(SUM(${column}),0) total FROM ${table}`))[0][0]);
  return JSON.stringify(values);
}
(async()=>{
  try {
    const [[db]]=await pool.query('SELECT DATABASE() name');
    const name=process.argv.find(v=>v.startsWith('--database='))?.slice(11);
    if(name!==db.name || !process.argv.includes('--apply')) throw new Error('Indique --database=NOMBRE_EXACTO --apply. Migración aditiva, sin modificar saldos existentes.');
    const before=await financialFingerprint();
    await migrateAdvances(pool);
    if(before!==await financialFingerprint())throw new Error('Los conteos o importes cambiaron durante la migración; revise actividad concurrente antes de continuar.');
    console.log('Migración de anticipos completada en '+db.name);
    console.log('Verificado: mismos conteos e importes en facturas, lecturas, pagos, ingresos, egresos y convenios.');
  } finally {await pool.end();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
