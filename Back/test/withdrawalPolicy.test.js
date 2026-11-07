const test = require('node:test');
const assert = require('node:assert/strict');
const {withdrawalPolicy, meterClosure} = require('../src/utils/withdrawalPolicy');

test('inicio, mitad y cuatro días antes del fin usan el mes anterior', () => {
  for (const day of ['01', '06', '15', '26']) {
    assert.equal(withdrawalPolicy(`2026-11-${day}`).closing_month, '2026-10');
  }
});
test('desde tres días antes hasta el último día exige el mes actual', () => {
  for (const day of ['27', '28', '29', '30']) {
    const policy = withdrawalPolicy(`2026-11-${day}`);
    assert.equal(policy.closing_month, '2026-11');
    assert.equal(policy.cutoff_date, '2026-11-27');
  }
});
test('contempla enero, meses de 31 días y febrero bisiesto', () => {
  assert.equal(withdrawalPolicy('2027-01-01').closing_month, '2026-12');
  for (const [before, cutoff] of [['2026-10-27', '2026-10-28'], ['2027-02-24', '2027-02-25'], ['2028-02-25', '2028-02-26']]) {
    assert.notEqual(withdrawalPolicy(before).closing_month, before.slice(0, 7));
    assert.equal(withdrawalPolicy(cutoff).closing_month, cutoff.slice(0, 7));
  }
});
const meter = {meter_id: 1, assignment_month: '2026-01'};
const october = {meter_id: 1, month_year: '2026-10', reading_id: 10, current_reading: 100, amount: 7};
test('octubre completo permite cierre en noviembre sin inventar ni duplicar cargos', () => {
  const closure = meterClosure(withdrawalPolicy('2026-11-06'), meter, [october]);
  assert.equal(closure.closing_month, '2026-10');
  assert.equal(closure.final_reading, 100);
  assert.equal(closure.final_amount, 7);
  assert.equal(meterClosure(withdrawalPolicy('2026-11-27'), meter, [october]).final_reading, null);
});
test('mantiene una lectura actual ya facturada, incluso con consumo cero', () => {
  const current = {...october, month_year: '2026-11', current_reading: 0};
  const closure = meterClosure(withdrawalPolicy('2026-11-06'), meter, [october, current]);
  assert.equal(closure.closing_month, '2026-11');
  assert.equal(closure.final_reading, 0);
  assert.equal(closure.closure_reason, 'current_reading');
});
test('cada medidor necesita su lectura y no acepta otra asignación ni un mes antiguo', () => {
  const policy = withdrawalPolicy('2026-11-06');
  assert.equal(meterClosure(policy, {...meter, meter_id: 2}, [october]).final_reading, null);
  assert.equal(meterClosure(policy, meter, [{...october, month_year: '2026-09'}]).final_reading, null);
  const closure = meterClosure(policy, {...meter, assignment_month: '2026-11'}, [october]);
  assert.equal(closure.closing_month, '2026-11');
  assert.equal(closure.final_reading, null);
  assert.equal(closure.closure_reason, 'new_assignment');
});
