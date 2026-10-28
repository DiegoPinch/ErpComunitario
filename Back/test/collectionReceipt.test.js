const test = require('node:test');
const assert = require('node:assert/strict');
const {assertReceiptTotals} = require('../src/models/collectionReceiptsModel');
const {renderCollectionReceipt} = require('../src/utils/collectionReceiptPdf');

const receipt = () => ({items:[{amount:7},{amount:85}],total_due:92,
  amount_tendered:100,change_amount:8,net_received:92});

test('el recibo concilia movimientos y efectivo neto, incluso con centavos',()=>{
  assert.doesNotThrow(()=>assertReceiptTotals(receipt()));
  assert.doesNotThrow(()=>assertReceiptTotals({items:[{amount:0.1},{amount:0.2}],
    total_due:0.3,net_received:0.3,amount_tendered:1,change_amount:0.7}));
});

test('no se entrega un PDF cuando falta un movimiento o no concilia el cambio',async()=>{
  const incomplete=receipt();incomplete.items.pop();
  await assert.rejects(renderCollectionReceipt(incomplete),/no concilia/);
  await assert.rejects(renderCollectionReceipt({...receipt(),change_amount:7}),/no concilia/);
  await assert.rejects(renderCollectionReceipt({...receipt(),net_received:100}),/no concilia/);
});

test('tickets térmicos conservan el ancho de facturas y dividen detalles extensos',async()=>{
  const pdf=await renderCollectionReceipt({...receipt(),collection_id:1,customer:'SOCIO DE PRUEBA',
    national_id:'0000000001',payment_date:'2026-10-19T12:00:00Z',payment_method:'cash',status:'posted',
    items:[{key:'F-1',kind:'invoice',document_id:1,month:'2026-09',amount:7,status:'posted',
      concepts:Array.from({length:100},(_,i)=>({description:'Concepto de prueba '+i,amount:0.07}))},
      {key:'D-1',kind:'debt',document_id:1,description:'Abono convenio',amount:85,status:'posted'}]});
  const boxes=[...pdf.toString('latin1').matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)];
  assert.ok(boxes.length>2,'el detalle largo debe continuar en más tickets');
  assert.ok(boxes.every(([,width,height])=>Number(width)===204 && Number(height)<=800));
  assert.ok(pdf.toString('latin1').trimEnd().endsWith('%%EOF'));
});
