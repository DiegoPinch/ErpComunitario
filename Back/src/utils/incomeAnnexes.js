const { money } = require('./accountingRules');

const assertIncomeAnnexes = (summaryRows, detailRows, expectedTotal) => {
    const sum = (rows, field) => money(rows.reduce((total, row) => total + money(row[field]||0), 0));
    for (const row of summaryRows) {
        if (money(row.invoices + row.agreements + row.extraordinary + (row.advances||0)) !== money(row.total)) {
            throw new Error('El resumen de ingresos no concilia por fila');
        }
    }
    for (const column of ['agreements', 'extraordinary', 'advances']) {
        if (sum(summaryRows, column) !== sum(detailRows.filter(row => row.column === column), 'total')) {
            throw new Error('El detalle de convenios y extraordinarios no coincide con las columnas del resumen');
        }
    }
    if (detailRows.some(row => !['agreements', 'extraordinary', 'advances'].includes(row.column)) ||
        sum(summaryRows, 'total') !== money(expectedTotal)) {
        throw new Error('Los anexos de ingresos no coinciden con el total global');
    }
};

const buildIncomeAnnexes = (incomes, expectedTotal) => {
    const byMonth = new Map();
    const invoiceMonths = new Map();
    const detailRows = [];
    const totals = { invoices: 0, agreements: 0, extraordinary: 0, advances: 0 };
    for (const income of incomes) {
        const column = {
            'Factura de Agua': 'invoices',
            'Pago Convenio/Deuda': 'agreements',
            'Ingreso Extraordinario': 'extraordinary',
            'Anticipo de socio': 'advances'
        }[income.type];
        if (!column) throw new Error('Tipo de ingreso no reconocido en el reporte integral');
        const amount = money(income.amount);
        // No usar fecha de cobro ni inferir un mes desde descripciones libres.
        const month = column === 'invoices' && /^\d{4}-(0[1-9]|1[0-2])$/.test(String(income.billing_month || ''))
            ? income.billing_month : 'SIN-MES';
        const row = byMonth.get(month) || { month, invoices: 0, agreements: 0, extraordinary: 0, advances: 0, total: 0 };
        row[column] = money(row[column] + amount);
        row.total = money(row.total + amount);
        byMonth.set(month, row);
        totals[column] = money(totals[column] + amount);
        if (column === 'invoices') {
            invoiceMonths.set(month, money((invoiceMonths.get(month) || 0) + amount));
        }
        if (column !== 'invoices') {
            detailRows.push({
                column, movementId: income.movement_id, date: income.trans_date,
                concept: String((column === 'agreements' ? income.agreement_desc : income.source_dest) || 'Sin descripción').trim(),
                payer: column === 'agreements' ? String(income.source_dest || '').trim() : '',
                reference: income.reference_number, accountId: income.account_id,
                bankName: income.bank_name, total: amount
            });
        }
    }
    const summaryRows = [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
    assertIncomeAnnexes(summaryRows, detailRows, expectedTotal);
    const invoiceRows = [...invoiceMonths.entries()].sort(([a], [b]) => a.localeCompare(b))
        .map(([month, total]) => ({ month, total }));
    return { summaryRows, invoiceRows, detailRows, totals, otherTotal: money(totals.agreements + totals.extraordinary + totals.advances) };
};

module.exports = { buildIncomeAnnexes, assertIncomeAnnexes };
