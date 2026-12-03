// Read-only integration checks. SQL fixtures use CTEs; no stored data is changed.
require('dotenv').config({quiet:true});
const assert=require('node:assert/strict');
const pool=require('../src/config/db');
const {assertCollectionReadings}=require('../src/utils/collectionReadings');
function fixtureDB({month='2026-10',removed='2026-10-04',readings=[[1,142,'2026-10'],[1,77,'2026-10']],extraHistory=[]}={}) {
  const tables={
    invoices:{columns:['invoice_id','user_id','billing_month','invoice_type'],rows:[[1,19,month,'water']]},
    meter_history:{columns:['user_id','meter_id','assignment_date','removal_date','assigned'],rows:[
      [19,78,'2026-02-01',removed,0],[19,142,removed,null,1],
      [19,77,'2026-02-01',null,1],...extraHistory
    ]},
    meters:{columns:['meter_id','type'],rows:[[78,'riego'],[142,'riego'],[77,'consumo'],[200,'riego']]},
    readings:{columns:['invoice_id','meter_id','month_year'],rows:readings}
  };
  const params=[];
  const ctes=Object.entries(tables).map(([name,{columns,rows}])=>{
    const selects=rows.length?rows.map(row=>{params.push(...row);return 'SELECT '+row.map(()=>'?').join(',');})
      :['SELECT '+columns.map(()=>'NULL').join(',')+' WHERE FALSE'];
    return `qa_${name} (${columns.join(',')}) AS (${selects.join(' UNION ALL ')})`;
  });
  return {query(sql,args){
    for(const name of Object.keys(tables))sql=sql.replace(new RegExp('\\b'+name+'\\b','g'),'qa_'+name);
    return pool.query('WITH '+ctes.join(',')+' '+sql,[...params,...args]);
  }};
}
async function run(){
  let passed=0;
  async function check(label,data,blocked=false){
    const operation=assertCollectionReadings(fixtureDB(data),[1]);
    if(blocked)await assert.rejects(operation,error=>error.status===409 && /faltan lecturas/.test(error.message));
    else await operation;
    console.log('PASS '+label);passed++;
  }
  await check('reemplazo el 4 de octubre: lectura del nuevo y consumo habilitan el cobro',{});
  await check('reemplazo el primer dia: retirado no bloquea',{removed:'2026-10-01'});
  await check('reemplazo el ultimo dia: retirado no bloquea',{removed:'2026-10-31'});
  await check('septiembre exige el antiguo aunque ya este retirado hoy',{
    month:'2026-09',readings:[[1,77,'2026-09']]
  },true);
  await check('septiembre completo permite cobrar sin exigir medidor nuevo de octubre',{
    month:'2026-09',readings:[[1,77,'2026-09'],[1,78,'2026-09']]
  });
  await check('medidor asignado en noviembre no bloquea octubre',{
    extraHistory:[[19,200,'2026-11-01',null,1]]
  });
  await check('medidor de otro socio no bloquea',{
    extraHistory:[[20,200,'2026-02-01',null,1]]
  });
  await check('falta riego activo: bloquea',{readings:[[1,77,'2026-10']]},true);
  await check('falta consumo activo: bloquea',{readings:[[1,142,'2026-10']]},true);
  await check('sin ninguna lectura: bloquea',{readings:[]},true);
  await check('lectura de otra factura no habilita el cobro',{
    readings:[[2,142,'2026-10'],[1,77,'2026-10']]
  },true);
  await check('lectura de otro mes no habilita el cobro',{
    readings:[[1,142,'2026-09'],[1,77,'2026-10']]
  },true);
  for(const [month,removed] of [['2026-02','2026-02-28'],['2028-02','2028-02-29'],['2026-12','2026-12-31']]){
    await check('reemplazo en fin de mes '+removed,{month,removed,readings:[[1,142,month],[1,77,month]]});
  }
  await check('retiro en enero conserva exigencia de lectura de diciembre',{
    month:'2026-12',removed:'2027-01-01',readings:[[1,77,'2026-12']]
  },true);
  console.log(passed+' casos de integracion aprobados.');
  const [pending]=await pool.query("SELECT invoice_id,user_id FROM invoices WHERE status='pending' AND total_amount>0");
  const missing=[];
  for(let index=0;index<pending.length;index+=200){
    const ids=pending.slice(index,index+200).map(row=>row.invoice_id);
    const capturingDB={async query(sql,args){const result=await pool.query(sql,args);missing.push(...result[0]);return [[]];}};
    await assertCollectionReadings(capturingDB,ids);
  }
  console.log(JSON.stringify({pending_invoices:pending.length,users:new Set(pending.map(row=>row.user_id)).size,
    missing_readings:missing,blocked_invoices:new Set(missing.map(row=>row.invoice_id)).size},null,2));
}
run().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>pool.end());
