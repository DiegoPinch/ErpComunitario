const test = require('node:test');
const assert = require('node:assert/strict');
const { buildIncomeAnnexes, assertIncomeAnnexes } = require('../src/utils/incomeAnnexes');

const fixture = () => [
    { type: 'Factura de Agua', billing_month: '2026-01', trans_date: '2026-02-01', amount: 564.62 },
    { type: 'Factura de Agua', billing_month: '2026-09', trans_date: '2026-10-01', amount: 569.54 },
    { type: 'Pago Convenio/Deuda', trans_date: '2026-10-01', amount: 388.30, movement_id: 7,
        agreement_desc: 'Facturas 2025', source_dest: 'Socio de prueba', reference_number: 'ABC' },
    { type: 'Ingreso Extraordinario', trans_date: '2026-09-01', amount: 2931.13, movement_id: 8, source_dest: 'Aporte' },
    { type: 'Ingreso Extraordinario', trans_date: '2026-10-01', amount: 866, movement_id: 9, source_dest: 'Aporte' }
];

test('separa el resumen mensual de facturas de convenios y extraordinarios cobrados en octubre', () => {
    const result = buildIncomeAnnexes(fixture(), 5319.59);
    assert.deepEqual(result.summaryRows, [
        { month: '2026-01', invoices: 564.62, agreements: 0, extraordinary: 0, advances:0, total: 564.62 },
        { month: '2026-09', invoices: 569.54, agreements: 0, extraordinary: 0, advances:0, total: 569.54 },
        { month: 'SIN-MES', invoices: 0, agreements: 388.30, extraordinary: 3797.13, advances:0, total: 4185.43 }
    ]);
    assert.equal(result.otherTotal, 4185.43);
    assert.deepEqual(result.invoiceRows, [
        { month: '2026-01', total: 564.62 },
        { month: '2026-09', total: 569.54 }
    ]);
    const othersOnly = buildIncomeAnnexes(fixture().slice(2), 4185.43);
    assert.deepEqual(othersOnly.invoiceRows, []);
    assert.equal(othersOnly.detailRows.length, 3);
});

test('detalle conserva cada cobro, incluso con conceptos repetidos, socio y referencia', () => {
    const result = buildIncomeAnnexes(fixture(), 5319.59);
    assert.equal(result.detailRows.length, 3);
    assert.deepEqual(result.detailRows.map(row => row.movementId), [7, 8, 9]);
    assert.equal(result.detailRows[0].payer, 'Socio de prueba');
    assert.equal(result.detailRows[0].reference, 'ABC');
    assert.equal(result.detailRows[0].concept, 'Facturas 2025');
    assert.equal(result.detailRows[1].concept, result.detailRows[2].concept);
});

test('bloquea detalle incompleto, duplicado o con importes asignados a otra columna', () => {
    const { summaryRows, detailRows } = buildIncomeAnnexes(fixture(), 5319.59);
    assert.throws(() => assertIncomeAnnexes(summaryRows, detailRows.slice(1), 5319.59), /no coincide/);
    assert.throws(() => assertIncomeAnnexes(summaryRows, [...detailRows, detailRows[0]], 5319.59), /no coincide/);
    const wrongType = detailRows.map(row => ({ ...row, column: 'extraordinary' }));
    assert.throws(() => assertIncomeAnnexes(summaryRows, wrongType, 5319.59), /no coincide/);
    assert.throws(() => buildIncomeAnnexes(fixture(), 5319.58), /total global/);
});

test('sin mes facturado no inventa fechas y suma centavos exactamente', () => {
    const result = buildIncomeAnnexes([
        { type: 'Factura de Agua', billing_month: null, trans_date: '2026-10-01', amount: 0.1 },
        { type: 'Ingreso Extraordinario', trans_date: '2026-10-01', amount: 0.2 }
    ], 0.3);
    assert.deepEqual(result.summaryRows, [{month:'SIN-MES',invoices:0.1,agreements:0,extraordinary:0.2,advances:0,total:0.3}]);
    assert.deepEqual(buildIncomeAnnexes([],0).detailRows, []);
    assert.throws(() => buildIncomeAnnexes([{type:'Desconocido',amount:1}],1), /no reconocido/);
});
