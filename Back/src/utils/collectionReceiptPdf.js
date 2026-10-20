const PDFDocument = require('pdfkit');
const { assertReceiptTotals } = require('../models/collectionReceiptsModel');
const { money } = require('./accountingRules');

const renderCollectionReceipt = async receipt => {
  assertReceiptTotals(receipt);
  const doc = new PDFDocument({size:'A4',margin:40,bufferPages:true,autoFirstPage:false});
  const chunks = [];
  const result = new Promise((resolve,reject)=>{
    doc.on('data',chunk=>chunks.push(chunk));
    doc.on('end',()=>resolve(Buffer.concat(chunks)));
    doc.on('error',reject);
  });
  const currency = value => `$${money(value).toFixed(2)}`;
  const ensure = height => {if(doc.y + height > 755) doc.addPage();};
  doc.on('pageAdded',()=>{
    doc.fillColor('#172554').font('Helvetica-Bold').fontSize(12)
      .text('JUNTA ADMINISTRADORA DE AGUA POTABLE',{align:'center'});
    doc.fontSize(10).text('COMUNIDAD CHALUAPAMBA',{align:'center'});
    doc.moveDown(0.5).fontSize(11).text(`RECIBO CONSOLIDADO - COBRO #${receipt.collection_id}`,{align:'center'});
    doc.font('Helvetica').fontSize(9).fillColor('#334155')
      .text(`Socio: ${receipt.customer} | Identificación: ${receipt.national_id || ''}`);
    doc.text(`Fecha de cobro: ${new Date(receipt.payment_date).toLocaleString('es-EC',{timeZone:'America/Guayaquil'})}`);
    if(receipt.status !== 'posted') doc.fillColor('#b91c1c').font('Helvetica-Bold').text('COBRO CON ANULACIONES - REVISAR MOVIMIENTOS');
    doc.fillColor('#1e293b').moveDown(0.8);
  });
  try {
    doc.addPage();
    const invoices = receipt.items.filter(i=>i.kind==='invoice').length;
    const debts = receipt.items.length-invoices;
    doc.font('Helvetica-Bold').fontSize(10).text(`${invoices} facturas y ${debts} abonos / deudas. ${receipt.items.length} movimientos en este comprobante.`);
    doc.moveDown(0.7);
    receipt.items.forEach((item,index)=>{
      ensure(75);
      doc.font('Helvetica-Bold').fontSize(10).fillColor(item.status==='posted'?'#172554':'#b91c1c');
      const title = item.kind==='invoice' ? `Factura #${item.document_id} | Mes: ${item.month || 'Sin mes'}` : `Convenio / deuda #${item.document_id}`;
      doc.text(`${index+1}. ${title} | ${currency(item.amount)} | ${item.key}${item.status==='posted'?'':' - ANULADO'}`);
      doc.font('Helvetica').fontSize(9).fillColor('#334155');
      if(item.kind==='debt') doc.text(item.description || 'Sin descripción');
      for(const reading of item.readings || []) {
        ensure(35);
        doc.text(`Medidor ${reading.code || '-'}: lectura anterior ${reading.previous_reading}, actual ${reading.current_reading}; consumo ${reading.consumption} m3; ${currency(reading.amount)}.`);
      }
      for(const concept of item.concepts || []) {
        ensure(30);
        doc.text(`${concept.description}: ${currency(concept.amount)}`);
      }
      doc.moveDown(0.8);
    });
    ensure(150);
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#172554').text('RESUMEN DEL COBRO');
    doc.font('Helvetica').fontSize(10).fillColor('#1e293b');
    const methods = {cash:'Efectivo',transfer:'Transferencia',deposit:'Depósito',card:'Tarjeta'};
    doc.text(`Método: ${methods[receipt.payment_method] || receipt.payment_method}`);
    if(receipt.bank_name) doc.text(`Destino: ${receipt.bank_name} - ${receipt.account_number || ''}`);
    if(receipt.reference_number) doc.text(`Referencia: ${receipt.reference_number}`);
    doc.font('Helvetica-Bold').text(`TOTAL REGISTRADO: ${currency(receipt.total_due)}`);
    doc.font('Helvetica').text(`Recibido: ${currency(receipt.amount_tendered)} | Cambio: ${currency(receipt.change_amount)}`);
    if(receipt.status!=='posted') {
      const active = receipt.items.filter(i=>i.status==='posted').reduce((s,i)=>s+money(i.amount),0);
      doc.text(`Importe vigente después de anulaciones: ${currency(active)}`);
    }
    doc.moveDown().fontSize(9).text('Todos los movimientos de este cobro están incluidos en este único comprobante. Conserve el número de cobro para solicitar una reimpresión.');
    const {count} = doc.bufferedPageRange();
    for(let page=0;page<count;page++) {
      doc.switchToPage(page);
      doc.font('Helvetica').fontSize(8).fillColor('#64748b')
        .text(`Cobro #${receipt.collection_id} | Página ${page+1} de ${count}`,40,790,{width:515,align:'center',lineBreak:false});
    }
    doc.end();
  } catch(error) { doc.destroy(error); }
  return result;
};

module.exports = {renderCollectionReceipt};
