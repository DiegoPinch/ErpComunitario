const PDFDocument = require('pdfkit');
const { assertReceiptTotals } = require('../models/collectionReceiptsModel');
const { money } = require('./accountingRules');

// Mismo ancho imprimible de los tickets de facturas (POS-80C).
const WIDTH = 204;
const MARGIN = 10;
const CONTENT_WIDTH = WIDTH - MARGIN * 2;
const MAX_HEIGHT = 800;
const currency = value => '$' + money(value).toFixed(2);
const months = ['ENERO','FEBRERO','MARZO','ABRIL','MAYO','JUNIO','JULIO','AGOSTO','SEPTIEMBRE','OCTUBRE','NOVIEMBRE','DICIEMBRE'];
const monthName = value => {
  const [year,month] = String(value || '').split('-');
  return months[Number(month)-1] ? year+'-'+months[Number(month)-1] : 'SIN MES FACTURADO';
};

const renderCollectionReceipt = async receipt => {
  assertReceiptTotals(receipt);
  const measure = new PDFDocument({size:[WIDTH,MAX_HEIGHT],margin:MARGIN});
  measure.resume();
  const text = (value, bold=false, size=9, align='left') => ({kind:'text',value:String(value),bold,size,align});
  const row = (label,value,bold=false,size=9) => ({kind:'row',label:String(label),value:String(value),bold,size});
  const rule = {kind:'rule'};
  const gap = {kind:'gap'};
  const height = block => {
    if(block.kind==='rule') return 10;
    if(block.kind==='gap') return 5;
    measure.font(block.bold?'Helvetica-Bold':'Helvetica').fontSize(block.size);
    if(block.kind==='row') return Math.max(
      measure.heightOfString(block.label,{width:115}),
      measure.heightOfString(block.value,{width:CONTENT_WIDTH-120})
    )+3;
    return measure.heightOfString(block.value,{width:CONTENT_WIDTH})+3;
  };
  const nationalId = String(receipt.national_id || '');
  const header = [text('JUNTA ADMINISTRADORA DE AGUA POTABLE',true,10,'center'),
    text('COMUNIDAD CHALUAPAMBA',true,9,'center'),rule,
    text('COMPROBANTE DE PAGO',true,10,'center'),
    text('COBRO #'+receipt.collection_id,true,9,'center'),
    text('FECHA: '+new Date(receipt.payment_date).toLocaleString('es-EC',{timeZone:'America/Guayaquil'})),
    text('CLIENTE: '+receipt.customer),
    text(nationalId ? 'CI/RUC: '+nationalId.slice(-4).padStart(nationalId.length,'x') : 'REGISTRO: '+(receipt.debtor_code || 'Sin documento')),rule];
  if(receipt.status!=='posted') header.push(text('COBRO CON ANULACIONES',true,9,'center'));
  const headerHeight = header.reduce((sum,b)=>sum+height(b),0);
  const footerHeight = 48;
  const pages=[];
  try {
    receipt.items.forEach((item,index)=>{
      const content = [];
      if(item.kind==='invoice') {
        content.push(text('MES: '+monthName(item.month),true,10,'center'),
          text('FACTURA Nro: 001-001-'+String(item.document_id).padStart(6,'0'),false,8,'center'));
      } else {
        content.push(text('RECIBO DE ABONO / PAGO',true,10,'center'),text('CONVENIO / DEUDA #'+item.document_id,true,9,'center'));
      }
      content.push(text('MOVIMIENTO: '+item.key,false,8,'center'));
      if(item.status!=='posted') content.push(text('ANULADO',true,11,'center'));
      content.push(gap);
      if(item.kind==='debt') content.push(text(item.description || 'Sin descripción'));
      for(const reading of item.readings || []) {
        const service = {riego:'RIEGO',consumo:'CONSUMO'}[reading.meter_type] || 'SERVICIO DE AGUA';
        content.push(row(service+' | '+reading.consumption+' m3',currency(reading.amount),true),
          text('Lect: '+reading.previous_reading+' - '+reading.current_reading));
      }
      for(const concept of item.concepts || []) content.push(row(concept.description || 'Rubro adicional',currency(concept.amount)));
      if(item.previously_paid>0)content.push(row('TOTAL FACTURA:',currency(item.invoice_total)),row('ANTICIPO YA APLICADO:', '-'+currency(item.previously_paid)));
      content.push(rule,row(item.kind==='invoice'?'SUBTOTAL MES:':'IMPORTE ABONO:',currency(item.amount),true),rule);
      if(index===receipt.items.length-1) {
        const methods={cash:'Efectivo',transfer:'Transferencia',deposit:'Depósito',card:'Tarjeta'};
        content.push(text('RESUMEN DE COBRO',true,10,'center'),
          text(receipt.items.filter(i=>i.kind==='invoice').length+' facturas / '+receipt.items.filter(i=>i.kind==='debt').length+' abonos',false,8,'center'),
          text('Método: '+(methods[receipt.payment_method] || receipt.payment_method)));
        if(receipt.bank_name) content.push(text('Destino: '+receipt.bank_name+' - '+(receipt.account_number || '')));
        if(receipt.reference_number) content.push(text('Referencia: '+receipt.reference_number));
        content.push(row('TOTAL OPERACIÓN:',currency(receipt.total_due),true,10),
          row('RECIBIDO:',currency(receipt.amount_tendered)),row('CAMBIO:',currency(receipt.change_amount)));
        if(receipt.status!=='posted') content.push(row('IMPORTE VIGENTE:',currency(receipt.items.filter(i=>i.status==='posted').reduce((s,i)=>s+money(i.amount),0)),true));
      } else content.push(text('Ver resumen de cobro en el último ticket',true,9,'center'));

      let blocks=[...header];
      let used=headerHeight;
      const finish=()=>pages.push({blocks,height:Math.ceil(used+footerHeight+MARGIN*2),item:index+1});
      for(const block of content) {
        const blockHeight=height(block);
        if(used+blockHeight+footerHeight+MARGIN*2>MAX_HEIGHT) {
          finish();
          blocks=[...header,text('CONTINUACIÓN '+item.key,true,9,'center')];
          used=blocks.reduce((sum,b)=>sum+height(b),0);
        }
        if(used+blockHeight+footerHeight+MARGIN*2>MAX_HEIGHT) throw new Error('Un detalle del recibo excede el tamaño del ticket');
        blocks.push(block);used+=blockHeight;
      }
      finish();
    });
  } catch(error) {measure.end();throw error;}

  const doc=new PDFDocument({autoFirstPage:false,margin:MARGIN});
  const chunks=[];
  const result=new Promise((resolve,reject)=>{
    doc.on('data',chunk=>chunks.push(chunk));
    doc.on('end',()=>resolve(Buffer.concat(chunks)));
    doc.on('error',reject);
  });
  try {
    pages.forEach((page,index)=>{
      doc.addPage({size:[WIDTH,page.height],margin:MARGIN});
      let y=MARGIN;
      for(const block of page.blocks) {
        const blockHeight=height(block);
        if(block.kind==='rule') {
          doc.moveTo(MARGIN,y+4).lineTo(WIDTH-MARGIN,y+4).dash(1,{space:1}).lineWidth(0.5).stroke('#000').undash();
        } else if(block.kind!=='gap') {
          doc.fillColor('#000').font(block.bold?'Helvetica-Bold':'Helvetica').fontSize(block.size);
          if(block.kind==='row') {
            doc.text(block.label,MARGIN,y,{width:115});
            doc.text(block.value,MARGIN+120,y,{width:CONTENT_WIDTH-120,align:'right'});
          } else doc.text(block.value,MARGIN,y,{width:CONTENT_WIDTH,align:block.align});
        }
        y+=blockHeight;
      }
      doc.font('Helvetica-Bold').fontSize(9).text('¡GRACIAS POR SU PAGO!',MARGIN,y+5,{width:CONTENT_WIDTH,align:'center'});
      doc.font('Helvetica').fontSize(8).text('Conserve este ticket para cualquier reclamo',MARGIN,y+18,{width:CONTENT_WIDTH,align:'center'});
      doc.fontSize(7).text('Cobro #'+receipt.collection_id+' | Ticket '+page.item+'/'+receipt.items.length+' | Pág. '+(index+1)+'/'+pages.length,MARGIN,y+32,{width:CONTENT_WIDTH,align:'center'});
    });
    doc.end();
  } catch(error) {doc.destroy(error);}
  finally {measure.end();}
  return result;
};

module.exports={renderCollectionReceipt};
