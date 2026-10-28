const test=require('node:test'),assert=require('node:assert/strict');
const {fineAmount,attendanceAmount,attendanceDescription}=require('../src/utils/attendanceFines');
test('tarifas de atraso aceptan cero y centavos, rechazan valores inválidos sin redondearlos',()=>{
  for(const value of [0,1,2.5,'1.00','99999999.99']) assert.equal(fineAmount(value),Number(value));
  for(const value of [-1,null,undefined,'',NaN,Infinity,1.005,100000000,'1e2',true]) assert.throws(()=>fineAmount(value),/importe/);
});
test('asistencia separa atraso de falta y muestra descripción de atraso en el recibo',()=>{
  const meeting={meeting_id:1,meeting_type:'session',reason:'Asamblea',amount:5,late_fine_amount:1,description:'Inasistencia'};
  assert.equal(attendanceAmount(meeting,'late'),1);assert.equal(attendanceAmount(meeting,'no'),5);
  assert.equal(attendanceAmount(meeting,'yes'),0);assert.equal(attendanceAmount(meeting,'justified'),0);
  assert.match(attendanceDescription(meeting,'late'),/atraso.*Sesión/);
  assert.equal(attendanceDescription(meeting,'no'),'Inasistencia');
});
