const {fail} = require('./fineSafety');

function fineAmount(value, label = 'La tarifa') {
  if (!['number','string'].includes(typeof value) || !/^\d+(\.\d{1,2})?$/.test(String(value)) ||
      !Number.isFinite(Number(value)) || Number(value) > 99999999.99) {
    throw fail(`${label} debe ser un importe entre 0 y 99999999.99, con máximo dos decimales`,400);
  }
  return Number(value);
}
const isFine = status => status === 'no' || status === 'late';
const attendanceAmount = (meeting,status) => status === 'late'
  ? fineAmount(meeting.late_fine_amount,'La tarifa por atraso')
  : status === 'no' ? fineAmount(meeting.amount,'La tarifa por inasistencia') : 0;
const attendanceDescription = (meeting,status) => status === 'late'
  ? `Multa por atraso a ${meeting.meeting_type === 'minga' ? 'Minga' : 'Sesión'} #${meeting.meeting_id}: ${meeting.reason}`.slice(0,255)
  : meeting.description;
module.exports = {fineAmount,isFine,attendanceAmount,attendanceDescription};
