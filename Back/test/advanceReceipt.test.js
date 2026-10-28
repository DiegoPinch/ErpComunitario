const test=require('node:test'),assert=require('node:assert/strict');
const {renderAdvanceReceipt}=require('../src/utils/advanceReceiptPdf');
const fixture=()=>({entry_id:1,kind:'deposit',amount:120,status:'posted',occurred_at:'2026-10-22T14:00:00Z',
  payment_method:'cash',description:'Anticipo anual',snapshot:{user:{name:'SOCIO QA',national_id:'0000000001'},items:[],balance_before:0,balance_after:120}});
test('anticipo térmico usa ancho de facturas y altura ajustada al contenido',async()=>{
  const pdf=await renderAdvanceReceipt(fixture());
  const boxes=[...pdf.toString('latin1').matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)];
  assert.equal(boxes.length,1);assert.equal(Number(boxes[0][1]),204);assert.ok(Number(boxes[0][2])<500);
  assert.ok(pdf.toString('latin1').trimEnd().endsWith('%%EOF'));
});
test('un lote extenso continúa en páginas térmicas sin perder el cierre del archivo',async()=>{
  const e=fixture();e.kind='application';e.amount=700;e.snapshot.balance_before=1000;e.snapshot.balance_after=300;
  e.snapshot.items=Array.from({length:100},(_,i)=>({invoice_id:i+1,month:'2026-01',amount:7,readings:[{meter_type:'consumo',consumption:0,previous_reading:10,current_reading:10,amount:7}],concepts:[]}));
  const pdf=await renderAdvanceReceipt(e),boxes=[...pdf.toString('latin1').matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)];
  assert.ok(boxes.length>5);assert.ok(boxes.every(b=>Number(b[1])===204&&Number(b[2])<=800));
  assert.ok(pdf.toString('latin1').trimEnd().endsWith('%%EOF'));
});
test('rechaza un recibo con saldo o facturas incompletas',async()=>{
  const e=fixture();e.snapshot.balance_after=121;await assert.rejects(renderAdvanceReceipt(e),/no concilia/);
  e.kind='application';e.snapshot.balance_before=240;e.snapshot.balance_after=120;await assert.rejects(renderAdvanceReceipt(e),/no concilia/);
});
