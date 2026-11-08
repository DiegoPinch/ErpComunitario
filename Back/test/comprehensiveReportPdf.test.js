const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Writable}=require('node:stream');
const {finished}=require('node:stream/promises');
const PDFDocument=require('pdfkit');
const reports=require('../src/models/reportsModel');
const periods=require('../src/models/accountingPeriodsModel');
const pool=require('../src/config/db');
const pdfPath=require.resolve('pdfkit');
const pages=[];
let automaticBreaks=0;
class ObservedDocument extends PDFDocument {
    addPage(options) {
        const result=super.addPage(options);
        this.page.qaText=[];
        pages.push(this.page);
        return result;
    }
    text(value,...args) {
        const before=this.page;
        before.qaText.push(String(value));
        const result=super.text(value,...args);
        if(this.page!==before)automaticBreaks++;
        return result;
    }
}
require.cache[pdfPath].exports=ObservedDocument;
const controller=require('../src/controllers/comprehensiveReportController');
require.cache[pdfPath].exports=PDFDocument;

const fixture=()=>{
    const receivables=Array.from({length:140},(_,index)=>({
        user_id:index+1,user_name:`PERSONA RETIRADA O HISTÓRICA ${index+1}`,national_id:null,
        agreement_id:index+1,billing_month:'2023-06',total_debt:7.15,
        description:'Deuda anterior por consumo de agua. '.repeat(6)
    }));
    return {
        bankAccounts:[],incomes:[],advanceBalances:[],receivables,
        expenses:Array.from({length:42},(_,index)=>({
            type:`Categoría ${index} con descripción extensa de varias líneas para comprobar la altura`,
            source_dest:'Detalle del egreso',amount:1,payment_method:'cash',trans_date:'2026-11-01'
        })),
        accountsReceivableDetails:{pendingInvoices:0,pendingAgreements:receivables.map(r=>({description:r.description,total:r.total_debt}))}
    };
};

test('integral con muchas deudas y categorías no genera páginas automáticas ni hojas con importes sueltos',async()=>{
    const originals={query:pool.query,report:reports.getComprehensiveReport};
    pool.query=async sql=>sql.includes('opening_cash')?[[{opening_cash:0}]]:[[]];
    reports.getComprehensiveReport=async()=>fixture();
    try {
        const chunks=[];
        const response=new Writable({write(chunk,encoding,done){chunks.push(chunk);done();}});
        response.setHeader=()=>{};
        const done=finished(response);
        await controller.getComprehensivePdf({query:{startDate:'2026-01-01',endDate:'2026-11-30'}},response,error=>response.destroy(error));
        await done;
        assert.equal(automaticBreaks,0,'Every table must reserve its measured height before drawing text');
        assert.ok(pages.length>10 && pages.length<45);
        for(const page of pages) assert.ok(page.qaText.join(' ').length>100,'No blank or nearly blank pages');
        const text=pages.flatMap(page=>page.qaText).join('\n');
        assert.ok(text.includes('PERSONA RETIRADA O HISTÓRICA 140'));
        assert.equal(text.split('$1,001.00').length-1,3,'Summary, agreements subtotal and detail must retain the exact amount');
        assert.ok(text.includes('Página 1 de '+pages.length));
        const pdf=Buffer.concat(chunks);
        assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
        if(process.env.INTEGRAL_QA_PDF)require('node:fs').writeFileSync(process.env.INTEGRAL_QA_PDF,pdf);
    } finally {pool.query=originals.query;reports.getComprehensiveReport=originals.report;}
});

test('integral rechaza diferencias entre detalle y resumen antes de enviar el PDF',async()=>{
    const originals={query:pool.query,report:reports.getComprehensiveReport};
    pool.query=async sql=>sql.includes('opening_cash')?[[{opening_cash:0}]]:[[]];
    const data=fixture();data.receivables.pop();
    reports.getComprehensiveReport=async()=>data;
    try {
        let error;
        await controller.getComprehensivePdf({query:{startDate:'2026-01-01',endDate:'2026-11-30'}},
            {setHeader(){assert.fail('Should validate before sending any PDF headers');}},value=>{error=value;});
        assert.match(error.message,/cuentas por cobrar no concilia/);
    } finally {pool.query=originals.query;reports.getComprehensiveReport=originals.report;}
});

test('cierre antiguo sin detalle mantiene el total guardado y no muestra un falso saldo cero en el anexo',async()=>{
    const originals={query:pool.query,report:reports.getComprehensiveReport,period:periods.getPeriodById};
    pool.query=async sql=>sql.includes('opening_cash')?[[{opening_cash:0}]]:[[]];
    const data=fixture();data.expenses=[];
    reports.getComprehensiveReport=async()=>data;
    periods.getPeriodById=async()=>({period_id:1,title:'Cierre anterior',start_date:'2026-01-01',end_date:'2026-11-30',system_balance:0,physical_balance:0,previous_balance:0,difference:0});
    try {
        const initialPageCount=pages.length;
        const response=new Writable({write(chunk,encoding,done){done();}});response.setHeader=()=>{};
        const done=finished(response);
        await controller.getComprehensivePdf({query:{periodId:1}},response,error=>response.destroy(error));
        await done;
        const text=pages.slice(initialPageCount).flatMap(page=>page.qaText).join('\n');
        assert.ok(text.includes('DETALLE NO DISPONIBLE EN LA INSTANTÁNEA DEL CIERRE'));
        assert.equal(text.split('TOTAL DE CUENTAS POR COBRAR').length-1,1);
    } finally {pool.query=originals.query;reports.getComprehensiveReport=originals.report;periods.getPeriodById=originals.period;}
});

test('corte actual incluye los tres cobros de la jornada aunque tengan hora posterior al reloj del servidor',async()=>{
    const originals={query:pool.query,report:reports.getComprehensiveReport,periods:periods.getAllPeriods};
    const now=new Date();
    const day=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
    pool.query=async sql=>sql.includes('opening_cash')?[[{opening_cash:0}]]:[[]];
    periods.getAllPeriods=async()=>[];
    let actualTotal;
    reports.getComprehensiveReport=async(start,end)=>{
        assert.equal(start,'1970-01-01 00:00:00');
        assert.equal(end,day+' 23:59:59');
        const incomes=[63,63,1.5].map((amount,index)=>({
            amount,type:'Pago Convenio/Deuda',source_dest:'DEUDOR QA',agreement_desc:'Deuda histórica',
            payment_method:'cash',account_id:null,movement_id:index+1,trans_date:day+[' 18:07:24',' 18:51:16',' 18:59:46'][index]
        })).filter(row=>row.trans_date>=start && row.trans_date<=end);
        actualTotal=incomes.reduce((sum,row)=>sum+row.amount,0);
        return {bankAccounts:[],incomes,expenses:[],advanceBalances:[],receivables:[],
            accountsReceivableDetails:{pendingInvoices:0,pendingAgreements:[]}};
    };
    try {
        const firstPage=pages.length;
        const response=new Writable({write(chunk,encoding,done){done();}});response.setHeader=()=>{};
        const done=finished(response);
        await controller.getComprehensivePdf({query:{}},response,error=>response.destroy(error));
        await done;
        assert.equal(actualTotal,127.5);
        const text=pages.slice(firstPage).flatMap(page=>page.qaText).join('\n');
        assert.ok(text.includes('$127.50'));
        assert.ok(text.includes('23:59'));
    } finally {pool.query=originals.query;reports.getComprehensiveReport=originals.report;periods.getAllPeriods=originals.periods;}
});
