// The caller supplies today's Ecuador calendar date, independent of server timezone.
function withdrawalPolicy(date) {
  const [year, month, day] = date.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const currentMonth = date.slice(0, 7);
  const previousMonth = new Date(Date.UTC(year, month - 1, 0)).toISOString().slice(0, 7);
  const daysRemaining = lastDay - day;
  return {current_month: currentMonth, previous_month: previousMonth,
    closing_month: daysRemaining <= 3 ? currentMonth : previousMonth,
    days_remaining: daysRemaining, cutoff_date: `${currentMonth}-${String(lastDay - 3).padStart(2, '0')}`};
}

function meterClosure(policy, meter, readings) {
  const ownReadings = readings.filter(r => r.meter_id === meter.meter_id && r.month_year >= meter.assignment_month);
  const current = ownReadings.find(r => r.month_year === policy.current_month);
  // Keep an already billed current reading. A new assignment cannot use last month's reading.
  const month = current || meter.assignment_month > policy.closing_month ? policy.current_month : policy.closing_month;
  const reading = ownReadings.find(r => r.month_year === month);
  return {closing_month: month, final_reading: reading?.current_reading ?? null,
    final_amount: reading?.amount ?? null, final_reading_id: reading?.reading_id ?? null,
    closure_reason: current ? 'current_reading' : meter.assignment_month > policy.closing_month ? 'new_assignment' : 'calendar'};
}
module.exports = {withdrawalPolicy, meterClosure};
