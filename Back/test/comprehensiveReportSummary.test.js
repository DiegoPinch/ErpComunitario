const test = require('node:test');
const assert = require('node:assert/strict');
const { buildAccountSummary, assertConceptTotals } = require('../src/utils/comprehensiveReportSummary');

const fixture = () => ({
    bankAccounts: [{ account_id: 3, bank_name: 'Banco', account_number: '123' }],
    openingCash: 0, openingAccounts: { 3: 0 },
    incomes: [
        { payment_method: 'cash', account_id: null, amount: '9440.47' },
        { payment_method: 'transfer', account_id: 3, amount: '500.00' }
    ],
    expenses: [
        { payment_method: 'cash', account_id: null, amount: '6597.95' },
        { payment_method: 'cash', account_id: 3, amount: '700.00' }
    ]
});

test('caso reportado: conceptos coinciden con la suma de cuentas y traspasos no son ingresos ni gastos', () => {
    const balances = buildAccountSummary(fixture());
    assert.deepEqual(balances.cash, {
        initial: 0, incomes: 9440.47, expenses: 6597.95, transfers: -700, balance: 2142.52
    });
    assert.equal(balances.accounts[3].incomes, 500);
    assert.equal(balances.accounts[3].transfers, 700);
    assert.equal(balances.accounts[3].balance, 1200);
    assert.deepEqual(balances.global, {
        initial: 0, incomes: 9940.47, expenses: 6597.95, transfers: 0, balance: 3342.52
    });
    assert.doesNotThrow(() => assertConceptTotals(balances,
        { agua: 5240.04, rubros: 235, multas: 280, extraordinario: 3797.13, deuda: 388.30 },
        { sueldo: 2600, otros: 3480.03, electricidad: 517.92 }));
});

test('saldo inicial, gastos bancarios y varias cuentas conservan la ecuación de saldos', () => {
    const input = fixture();
    input.openingCash = 100;
    input.openingAccounts = { 3: 20, 4: 80 };
    input.bankAccounts.push({ account_id: 4, bank_name: 'Otro', account_number: '456' });
    input.expenses.push({ payment_method: 'transfer', account_id: 3, amount: 10.15 });
    input.expenses.push({ payment_method: 'cash', account_id: 4, amount: 20.25 });
    const balances = buildAccountSummary(input);
    assert.equal(balances.global.initial, 200);
    assert.equal(balances.global.balance, 3532.37);
    assert.equal(balances.global.expenses, 6608.10);
    assert.equal(balances.global.transfers, 0);
    assert.equal(balances.accounts[4].balance, 100.25);
});

test('sin movimientos conserva saldos iniciales y acepta resúmenes vacíos', () => {
    const balances = buildAccountSummary({ bankAccounts: [], openingCash: 25, openingAccounts: {}, incomes: [], expenses: [] });
    assert.equal(balances.global.balance, 25);
    assert.doesNotThrow(() => assertConceptTotals(balances, {}, {}));
});

test('rechaza diferencias de un centavo en cualquiera de los resúmenes', () => {
    const balances = buildAccountSummary(fixture());
    assert.throws(() => assertConceptTotals(balances, { total: 9940.46 }, { total: 6597.95 }), /ingresos por concepto/);
    assert.throws(() => assertConceptTotals(balances, { total: 9940.47 }, { total: 6597.96 }), /egresos por categoría/);
    assert.throws(() => assertConceptTotals({ global: { incomes: 0.01, expenses: 0 } }, { a: 0.005, b: 0.005 }, {}), /ingresos por concepto/);
});

test('no oculta cuentas desconocidas ni cobros con asignación contradictoria', () => {
    const input = fixture();
    input.expenses[1].account_id = 999;
    assert.throws(() => buildAccountSummary(input), /cuenta bancaria desconocida/);
    const contradictory = fixture();
    contradictory.incomes[0].account_id = 3;
    assert.throws(() => buildAccountSummary(contradictory), /efectivo asignado a un banco/);
});
