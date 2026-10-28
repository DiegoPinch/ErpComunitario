const PDFDocument=require('pdfkit');
const cash=n=>'$'+Number(n).toFixed(2);
const WIDTH=204,MARGIN=10,MAX_HEIGHT=800;
// Same printable width as invoice tickets, with variable paper length.
async function renderAdvanceReceipt(e) {
  const p=e.snapshot,blocks=[];
  const cents=n=>Math.round(Number(n)*100);
  if(!p || !Array.isArray(p.items) || !Number.isFinite(Number(e.amount)) || cents(e.amount)<=0 ||
    (e.kind==='application' && p.items.reduce((s,i)=>s+cents(i.amount),0)!==cents(e.amount)) ||
    cents(p.balance_before)+(e.kind==='deposit'?cents(e.amount):-cents(e.amount))!==cents(p.balance_after))
    throw new Error('El comprobante de anticipo no concilia con sus movimientos y saldos');
  const line=(value,bold=false)=>blocks.push({value:String(value),bold});
  const title={deposit:'RECIBO DE ANTICIPO',application:'PAGO CON SALDO A FAVOR',refund:'DEVOLUCIÓN DE ANTICIPO'}[e.kind];
  const header=[{value:'JUNTA ADMINISTRADORA DE AGUA POTABLE',bold:true},{value:'COMUNIDAD CHALUAPAMBA'},
    {value:title,bold:true},{value:'MOVIMIENTO #'+e.entry_id,bold:true}];
  if(e.status==='voided'){header.push({value:'ANULADO',bold:true});line(e.void_reason);}
  line(new Date(e.occurred_at).toLocaleString('es-EC',{timeZone:'America/Guayaquil'}));
  line(p.user.name,true);const ci=String(p.user.national_id);line('CI: '+ci.slice(-4).padStart(ci.length,'x'));
  line(e.description);
  if(e.payment_method)line('Medio: '+({cash:'Efectivo',transfer:'Transferencia',deposit:'Depósito',card:'Tarjeta'}[e.payment_method]||e.payment_method));
  if(p.bank)line(p.bank.bank_name+' / '+p.bank.account_number);
  if(e.reference_number)line('Referencia: '+e.reference_number);
  for(const i of p.items) {
    line('FACTURA #'+i.invoice_id+' / '+(i.month||'Sin mes'),true);
    if(i.invoice_total!==undefined)line('Total de la factura: '+cash(i.invoice_total));
    if(i.remaining_before!==undefined && i.invoice_total>i.remaining_before)line('Pagado anteriormente: '+cash(i.invoice_total-i.remaining_before));
    for(const r of i.readings){line((r.meter_type==='riego'?'RIEGO':'CONSUMO')+' | '+r.consumption+' m3 | '+cash(r.amount),true);line('Lect: '+r.previous_reading+' - '+r.current_reading);}
    for(const c of i.concepts)line(c.description+': '+cash(c.amount));
    line('Pagado con anticipo: '+cash(i.amount),true);
    if(i.remaining_after!==undefined)line('Pendiente en factura: '+cash(i.remaining_after),true);
  }
  line('TOTAL: '+cash(e.amount),true);
  line('Saldo anterior: '+cash(p.balance_before));line('Saldo posterior: '+cash(p.balance_after),true);
  line('Saldos al registrar este movimiento.');
  line(e.kind==='deposit'?'El anticipo no fija el costo anual. Se aplicará a facturas emitidas con lecturas completas.':e.kind==='application'?'Uso de dinero recibido previamente. No representa un nuevo ingreso a caja.':'Devolución de saldo no utilizado.');
  const measure=new PDFDocument({size:[WIDTH,MAX_HEIGHT],margin:MARGIN});measure.resume();
  const height=b=>{measure.font(b.bold?'Helvetica-Bold':'Helvetica').fontSize(9);return measure.heightOfString(b.value,{width:WIDTH-2*MARGIN})+5;};
  const headerHeight=header.reduce((s,b)=>s+height(b),0),pages=[];
  let page=[...header],used=headerHeight;
  const finish=()=>{pages.push({blocks:page,height:Math.ceil(used+2*MARGIN+24)});page=[...header];used=headerHeight;};
  for(const b of blocks.flatMap(b=>b.value.length>400?(b.value.match(/[\s\S]{1,400}/g)||[]).map(value=>({...b,value})):[b])){
    const h=height(b);if(used+h+2*MARGIN+24>MAX_HEIGHT)finish();
    page.push(b);used+=h;
  }
  finish();measure.end();
  const doc=new PDFDocument({autoFirstPage:false,margin:MARGIN}),chunks=[];
  const done=new Promise((resolve,reject)=>{doc.on('data',b=>chunks.push(b));doc.on('end',()=>resolve(Buffer.concat(chunks)));doc.on('error',reject);});
  for(const [index,paper] of pages.entries()) {
    doc.addPage({size:[WIDTH,paper.height],margin:MARGIN});
    for(const b of paper.blocks){doc.font(b.bold?'Helvetica-Bold':'Helvetica').fontSize(9).text(b.value,{width:WIDTH-2*MARGIN});doc.y+=5;}
    doc.font('Helvetica').fontSize(7).text('Anticipo #'+e.entry_id+' | '+(index+1)+'/'+pages.length,MARGIN,paper.height-20,{lineBreak:false});
  }
  doc.end();return done;
}
module.exports={renderAdvanceReceipt};
