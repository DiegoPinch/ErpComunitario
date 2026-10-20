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
