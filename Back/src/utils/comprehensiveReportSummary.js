const { money } = require('./accountingRules');

// Traspasos son movimientos de fondos propios, separados de ingresos y gastos.
const buildAccountSummary = ({ bankAccounts, openingCash, openingAccounts, incomes, expenses }) => {
    const row = initial => ({ initial: money(initial), incomes: 0, expenses: 0, transfers: 0, balance: 0 });
    const balances = { cash: row(openingCash), accounts: {}, global: row(0) };
    for (const account of bankAccounts) {
        balances.accounts[account.account_id] = {
            ...row(openingAccounts[account.account_id] || 0),
            name: `${account.bank_name} - ${account.account_number}`
        };
    }
    const add = (target, field, amount) => { target[field] = money(target[field] + money(amount)); };
    const accountFor = id => {
        const account = balances.accounts[id];
        if (!account) throw new Error('No se puede emitir el integral: movimiento con cuenta bancaria desconocida');
        return account;
    };
    for (const income of incomes) {
        if (income.payment_method === 'cash' && income.account_id) {
            throw new Error('No se puede emitir el integral: cobro en efectivo asignado a un banco');
        }
        const target = income.payment_method === 'cash' ? balances.cash : accountFor(income.account_id);
        add(target, 'incomes', income.amount);
    }
    for (const expense of expenses) {
        if (expense.payment_method === 'cash' && expense.account_id) {
            add(balances.cash, 'transfers', -money(expense.amount));
            add(accountFor(expense.account_id), 'transfers', expense.amount);
        } else {
            const target = expense.payment_method === 'cash' ? balances.cash : accountFor(expense.account_id);
            add(target, 'expenses', expense.amount);
        }
    }
    for (const account of [balances.cash, ...Object.values(balances.accounts)]) {
        account.balance = money(account.initial + account.incomes - account.expenses + account.transfers);
        for (const field of ['initial', 'incomes', 'expenses', 'transfers', 'balance']) {
            add(balances.global, field, account[field]);
        }
    }
    if (balances.global.transfers !== 0 ||
        money(balances.global.initial + balances.global.incomes - balances.global.expenses) !== balances.global.balance) {
        throw new Error('No se puede emitir el integral: caja y bancos no concilian con los movimientos');
    }
    return balances;
};

const assertConceptTotals = (balances, incomeConceptTotals, expenseCategoryTotals) => {
    // Comparar también la suma de los importes visibles, redondeados a centavos.
    for (const [label, values, expected] of [
        ['ingresos por concepto', incomeConceptTotals, balances.global.incomes],
        ['egresos por categoría', expenseCategoryTotals, balances.global.expenses]
    ]) {
        const total = money(Object.values(values).reduce((sum, amount) => sum + Number(amount), 0));
        const displayedTotal = money(Object.values(values).reduce((sum, amount) => sum + money(amount), 0));
        if (total !== money(expected) || displayedTotal !== money(expected)) {
            throw new Error(`No se puede emitir el integral: el resumen de ${label} no coincide con el total global`);
        }
    }
};

module.exports = { buildAccountSummary, assertConceptTotals };
