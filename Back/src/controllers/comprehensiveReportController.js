const reportsModel = require('../models/reportsModel');
const PDFDocument = require('pdfkit');
const { drawReportHeader } = require('../utils/reportHeader');
const pool = require('../config/db');
const { buildAccountSummary, assertConceptTotals } = require('../utils/comprehensiveReportSummary');
const { buildIncomeAnnexes } = require('../utils/incomeAnnexes');

const formatDate = (dateStr) => {
    try {
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return dateStr;
        const pad = (n) => String(n).padStart(2, '0');
        return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    } catch (e) {
        return dateStr;
    }
};

const formatCurrency = (amount) => {
    return '$' + parseFloat(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const translatePaymentMethod = (method) => {
    switch (String(method).toLowerCase()) {
        case 'cash': return 'Efectivo';
        case 'transfer': return 'Transf.';
        case 'deposit': return 'Depósito';
        case 'card': return 'Tarjeta';
        default: return method || 'Otro';
    }
};

const accountingPeriodsModel = require('../models/accountingPeriodsModel');

const getComprehensivePdf = async (req, res, next) => {
    try {
        const { periodId, startDate, endDate, startMonth, endMonth } = req.query;
        let resolvedStartDate, resolvedEndDate, periodTitle;
        let administrationName = '';
        let administrationId = null;
        let boardMembers = [];

        const formatDateOnly = (dStr) => {
            if (typeof dStr==='string' && /^\d{4}-\d{2}-\d{2}$/.test(dStr)) {
                return dStr.split('-').reverse().join('/');
            }
            try {
                const d = new Date(dStr);
                if (isNaN(d.getTime())) return dStr;
                const pad = (n) => String(n).padStart(2, '0');
                return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
            } catch(e) { return dStr; }
        };

        let periodData = null;
        if (periodId && periodId !== 'null' && periodId !== 'undefined') {
            const period = await accountingPeriodsModel.getPeriodById(periodId);
            if (!period) {
                return res.status(404).json({ message: 'Corte contable no encontrado' });
            }
            
            // Forzar las fechas a abarcar el día completo
            const sd = new Date(period.start_date);
            resolvedStartDate = `${sd.getFullYear()}-${String(sd.getMonth() + 1).padStart(2, '0')}-${String(sd.getDate()).padStart(2, '0')} 00:00:00`;
            
            const ed = new Date(period.end_date);
            resolvedEndDate = `${ed.getFullYear()}-${String(ed.getMonth() + 1).padStart(2, '0')}-${String(ed.getDate()).padStart(2, '0')} 23:59:59`;

            periodTitle = `Corte: ${period.title}`;
            administrationName = period.administration_name;
            administrationId = period.administration_id;
            periodData = period;
        } else if (startDate && endDate) {
            resolvedStartDate = `${startDate} 00:00:00`;
            resolvedEndDate = `${endDate} 23:59:59`;
            periodTitle = `Reporte Contable: del ${formatDateOnly(startDate)} al ${formatDateOnly(endDate)}`;
            
            const [adminRow] = await pool.query("SELECT name, administration_id FROM administrations WHERE status = 'active' LIMIT 1");
            if (adminRow.length > 0) {
                administrationName = adminRow[0].name;
                administrationId = adminRow[0].administration_id;
            }
        } else if (startMonth && endMonth) {
            resolvedStartDate = `${startMonth}-01 00:00:00`;
            const [ey, em] = endMonth.split('-');
            const lastDay = new Date(parseInt(ey), parseInt(em), 0).getDate();
            resolvedEndDate = `${endMonth}-${String(lastDay).padStart(2,'0')} 23:59:59`;
            periodTitle = `Reporte Contable: de ${startMonth} a ${endMonth}`;
            
            const [adminRow] = await pool.query("SELECT name, administration_id FROM administrations WHERE status = 'active' LIMIT 1");
            if (adminRow.length > 0) {
                administrationName = adminRow[0].name;
                administrationId = adminRow[0].administration_id;
            }
        } else {
            // Current unclosed period
            const allPeriods = await accountingPeriodsModel.getAllPeriods();
            if (allPeriods.length > 0) {
                const nextOpenDay = new Date(allPeriods[0].end_date);
                nextOpenDay.setDate(nextOpenDay.getDate() + 1);
                resolvedStartDate = `${nextOpenDay.getFullYear()}-${String(nextOpenDay.getMonth() + 1).padStart(2, '0')}-${String(nextOpenDay.getDate()).padStart(2, '0')} 00:00:00`;
            } else {
                resolvedStartDate = '1970-01-01 00:00:00'; // Fallback if no periods exist
            }
            // Use current time as end date
            const now = new Date();
            resolvedEndDate = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}:${String(now.getSeconds()).padStart(2,'0')}`;
            periodTitle = 'Corte Actual (En curso)';
            
            const [adminRow] = await pool.query("SELECT name, administration_id FROM administrations WHERE status = 'active' LIMIT 1");
            if (adminRow.length > 0) {
                administrationName = adminRow[0].name;
                administrationId = adminRow[0].administration_id;
            }
        }

        if (administrationId) {
            const [bmRows] = await pool.query(
                `SELECT bm.role, CONCAT(u.first_name, ' ', u.last_name) as member_name
                 FROM board_members bm
                 JOIN users u ON bm.user_id = u.user_id
                 WHERE bm.administration_id = ? AND bm.active = 1`,
                [administrationId]
            );
            boardMembers = bmRows;
        }

        let periodSnapshot = null;
        if (periodData?.snapshot_json) {
            try {
                periodSnapshot = typeof periodData.snapshot_json === 'string'
                    ? JSON.parse(periodData.snapshot_json)
                    : periodData.snapshot_json;
            } catch (_) {
                throw new Error('El cierre guardado contiene una instantánea inválida');
            }
            // MySQL JSON may normalize whitespace/key order; verify the values against the persisted columns below.
            if (Math.abs(Number(periodSnapshot.system_balance)-Number(periodData.system_balance))>0.005 ||
                Math.abs(Number(periodSnapshot.total_incomes)-Number(periodData.total_incomes))>0.005 ||
                Math.abs(Number(periodSnapshot.total_expenses)-Number(periodData.total_expenses))>0.005) {
                throw new Error('Los totales del cierre y su instantánea no coinciden');
            }
        }
        const data = await reportsModel.getComprehensiveReport(resolvedStartDate, resolvedEndDate, periodSnapshot);
        
        // Formatear datos
        const bankAccounts = data.bankAccounts;
        const incomes = data.incomes;
        const expenses = data.expenses;
        const accountsReceivableDetails = data.accountsReceivableDetails;

        // 1. Obtener saldos iniciales antes de resolvedStartDate
        const [openingCashRes] = await pool.query(`
            SELECT 
                (
                    COALESCE((SELECT SUM(invoice_amount) FROM payments WHERE status='posted' AND payment_date < ? AND account_id IS NULL), 0) +
                    COALESCE((SELECT SUM(amount_paid) FROM debt_payments WHERE status='posted' AND payment_date < ? AND account_id IS NULL), 0) +
                    COALESCE((SELECT SUM(amount) FROM other_incomes WHERE status='posted' AND income_date < ? AND account_id IS NULL), 0) -
                    COALESCE((SELECT SUM(amount) FROM expenses WHERE status='posted' AND expense_date < ? AND payment_method = 'cash'), 0)
                ) as opening_cash
        `, [resolvedStartDate, resolvedStartDate, resolvedStartDate, resolvedStartDate]);
        const openingCash = parseFloat(openingCashRes[0]?.opening_cash || 0);

        const [openingAccountsRows] = await pool.query(`
            SELECT 
                b.account_id,
                (
                    b.initial_balance +
                    COALESCE((SELECT SUM(invoice_amount) FROM payments WHERE status='posted' AND payment_date < ? AND account_id = b.account_id), 0) +
                    COALESCE((SELECT SUM(amount_paid) FROM debt_payments WHERE status='posted' AND payment_date < ? AND account_id = b.account_id), 0) +
                    COALESCE((SELECT SUM(amount) FROM other_incomes WHERE status='posted' AND income_date < ? AND account_id = b.account_id), 0) -
                    COALESCE((SELECT SUM(amount) FROM expenses WHERE status='posted' AND expense_date < ? AND account_id = b.account_id AND payment_method != 'cash'), 0) +
                    COALESCE((SELECT SUM(amount) FROM expenses WHERE status='posted' AND expense_date < ? AND account_id = b.account_id AND payment_method = 'cash'), 0)
                ) as opening_balance
            FROM bank_accounts b
        `, [resolvedStartDate, resolvedStartDate, resolvedStartDate, resolvedStartDate, resolvedStartDate]);

        const openingAccounts = {};
        openingAccountsRows.forEach(row => {
            openingAccounts[row.account_id] = parseFloat(row.opening_balance || 0);
        });

        const balances = buildAccountSummary({
            bankAccounts, openingCash, openingAccounts, incomes, expenses
        });

        // --- Agrupación por Conceptos Contables ---
        const incomeConceptTotals = {};
        
        const normalizeIncomeKey = (key) => {
            if (!key) return 'Otros';
            const normalized = String(key).trim().toLowerCase();
            if (normalized === 'venta de ramal' || normalized === 'instalación' || normalized === 'instalacion') {
                return 'Venta de Ramal';
            }
            if (normalized === 'multa' || normalized === 'multas' || normalized === 'multas de agua') {
                return 'Multas';
            }
            if (normalized === 'donación' || normalized === 'donacion') {
                return 'Donaciones';
            }
            if (normalized === 'cuota extraordinaria' || normalized === 'cuotas extraordinarias') {
                return 'Cuotas Extraordinarias';
            }
            if (normalized === 'consumo de agua' || normalized === 'factura de agua') {
                return 'Consumo de Agua';
            }
            if (normalized === 'pago convenio/deuda' || normalized === 'convenio' || normalized === 'deuda' || normalized === 'pago de convenios') {
                return 'Deuda Histórica';
            }
            // Capitalize
            return key.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
        };

        incomes.forEach(i => {
            const amt = parseFloat(i.amount) || 0;
            const type = i.type || 'Sin Especificar';
            
            if (type === 'Factura de Agua') {
                if (i.invoice_type === 'installation') {
                    const normKey = normalizeIncomeKey('Venta de Ramal');
                    incomeConceptTotals[normKey] = (incomeConceptTotals[normKey] || 0) + amt;
                } else if (i.invoice_type === 'legacy_debt') {
                    const normKey = normalizeIncomeKey('Pago Convenio/Deuda');
                    incomeConceptTotals[normKey] = (incomeConceptTotals[normKey] || 0) + amt;
                } else {
                    const ratio = i.total_amount > 0 ? (amt / i.total_amount) : 1;
                    let water = parseFloat(i.water_component || 0) * ratio;
                    let fine = parseFloat(i.fine_component || 0) * ratio;
                    let additional = parseFloat(i.additional_component || 0) * ratio;

                    // Fallback
                    if (water + fine + additional === 0 && amt > 0) {
                        if (i.invoice_type === 'water') {
                            water = amt;
                        } else {
                            additional = amt;
                        }
                    }
                    
                    const waterKey = normalizeIncomeKey('Consumo de Agua');
                    const fineKey = normalizeIncomeKey('Multas');
                    const additionalKey = normalizeIncomeKey('Rubros Adicionales');

                    if (water > 0) {
                        incomeConceptTotals[waterKey] = (incomeConceptTotals[waterKey] || 0) + water;
                    }
                    if (fine > 0) {
                        incomeConceptTotals[fineKey] = (incomeConceptTotals[fineKey] || 0) + fine;
                    }
                    if (additional > 0) {
                        incomeConceptTotals[additionalKey] = (incomeConceptTotals[additionalKey] || 0) + additional;
                    }
                }
            } else {
                let keyToNormalize = type;
                const descLower = String(i.source_dest || '').toLowerCase();
                const agreementDescLower = String(i.agreement_desc || '').toLowerCase();
                
                if (type!=='Anticipo de socio' && (descLower.includes('ramal') || descLower.includes('conexion') || descLower.includes('conexión') ||
                    agreementDescLower.includes('ramal') || agreementDescLower.includes('conexion') || agreementDescLower.includes('conexión'))) {
                    keyToNormalize = 'Venta de Ramal';
                }
                const normKey = normalizeIncomeKey(keyToNormalize);
                incomeConceptTotals[normKey] = (incomeConceptTotals[normKey] || 0) + amt;
            }
        });

        const expenseCategoryTotals = {};
        expenses.forEach(e => {
            if (e.payment_method === 'cash' && e.account_id) return;
            const amt = parseFloat(e.amount) || 0;
            const type = e.type || 'Sin Categoría';
            expenseCategoryTotals[type] = (expenseCategoryTotals[type] || 0) + amt;
        });

        // Validar antes de enviar cabeceras o bytes del PDF.
        assertConceptTotals(balances, incomeConceptTotals, expenseCategoryTotals);
        const incomeAnnexes = buildIncomeAnnexes(incomes, balances.global.incomes);

        // --- Generar PDF ---
        const doc = new PDFDocument({ margin: 30, size: 'A4', bufferPages: true });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename=Reporte_Integral.pdf`);
        doc.pipe(res);

        // Header
        drawReportHeader(doc, 'Estado Integral Contable y Cierre');
        doc.moveDown(0.35);
        doc.fontSize(9).fillColor('#64748b').text(periodData
            ? `Cierre guardado #${periodData.period_id} | Responsable: ${periodData.treasurer_username || ''}`
            : 'CONSULTA PROVISIONAL - Período sin cierre guardado', { align: 'center' });
        if (periodData?.integrity_hash) doc.fontSize(6).text(`Integridad: ${periodData.integrity_hash}`, {align:'center'});
        doc.moveDown(1);

        const titleY = doc.y;
        doc.rect(30, titleY, 535, 25).fill('#f1f5f9');
        doc.fillColor('#1e293b').fontSize(12).text(periodTitle.toUpperCase(), 40, titleY + 7, { bold: true });

        doc.fontSize(9).fillColor('#64748b').text(`Desde: ${formatDate(resolvedStartDate)}  -  Hasta: ${formatDate(resolvedEndDate)}`, 30, titleY + 35, { align: 'left' });
        doc.text(`Generado: ${new Date().toLocaleString()}`, 30, titleY + 35, { align: 'right', width: 535 });
        doc.moveDown(1.5);

        // --- Tabla de Resumen ---
        let currentY = doc.y;

        const summaryColumns = [
            { key: 'name', label: 'CUENTA / ENTIDAD', width: 160 },
            { key: 'initial', label: 'SALDO INICIAL', width: 75 },
            { key: 'incomes', label: 'INGRESOS', width: 75 },
            { key: 'expenses', label: 'EGRESOS', width: 75 },
            { key: 'transfers', label: 'TRASPASOS +/-', width: 75 },
            { key: 'balance', label: 'SALDO FINAL', width: 75 }
        ];
        const drawSummaryRow = (label, values, isHeader = false, isBold = false) => {
            doc.font(isBold || isHeader ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
            const cells = summaryColumns.map(column => {
                if (isHeader) return column.label;
                if (column.key === 'name') return label;
                const value = values[column.key];
                if (column.key === 'transfers') {
                    return value === 0 ? '$0.00' : `${value > 0 ? '+' : '-'}${formatCurrency(Math.abs(value))}`;
                }
                return formatCurrency(value);
            });
            const rowH = Math.max(22, ...cells.map((cell, index) =>
                doc.heightOfString(cell, { width: summaryColumns[index].width - 10 }) + 10));
            if (currentY + rowH > 750) { doc.addPage(); currentY = 40; }
            if (isHeader) doc.rect(30, currentY, 535, rowH).fill('#3b82f6');
            else if (isBold) doc.rect(30, currentY, 535, rowH).fill('#e2e8f0');
            else doc.rect(30, currentY, 535, rowH).stroke('#e2e8f0');
            let x = 30;
            summaryColumns.forEach((column, index) => {
                doc.fillColor(isHeader ? '#ffffff' : '#1e293b')
                    .font(isBold || isHeader ? 'Helvetica-Bold' : 'Helvetica');
                if (!isHeader && column.key === 'balance') {
                    doc.fillColor(values.balance >= 0 ? '#059669' : '#dc2626').font('Helvetica-Bold');
                }
                doc.text(cells[index], x + 5, currentY + 5, {
                    width: column.width - 10, align: index === 0 ? 'left' : 'right'
                });
                x += column.width;
            });
            currentY += rowH;
        };

        drawSummaryRow('', null, true);
        drawSummaryRow('Efectivo Físico (Caja)', balances.cash);
        Object.values(balances.accounts).forEach(account => drawSummaryRow(account.name, account));
        drawSummaryRow('TOTAL CAJA + BANCOS', balances.global, false, true);

        doc.font('Helvetica').fontSize(8).fillColor('#475569');
        doc.text('Los resúmenes inferiores desglosan los INGRESOS y EGRESOS del TOTAL CAJA + BANCOS.',
            30, currentY + 8, { width: 535 });
        doc.text('Saldo final = saldo inicial + ingresos - egresos + traspasos. Los traspasos mueven dinero entre cuentas; su total es $0.00.',
            30, doc.y + 4, { width: 535 });
        currentY = doc.y + 6;
        doc.y = currentY;

        if (periodData) {
            let auditY = currentY + 15;
            doc.rect(30, auditY, 535, 50).stroke('#cbd5e1').lineWidth(1);

            // Título de Auditoría de Caja
            doc.fillColor('#1e293b').fontSize(9).font('Helvetica-Bold');
            doc.text('AUDITORÍA DE CIERRE DE CAJA (CORTE CONTABLE)', 40, auditY + 6);

            // Subtítulos
            doc.fontSize(8).font('Helvetica');
            doc.text(`Título: ${periodData.title}`, 40, auditY + 18);
            doc.text(`Saldo Anterior: ${formatCurrency(periodData.previous_balance)}`, 40, auditY + 30);

            doc.text(`Saldo Sistema: ${formatCurrency(periodData.system_balance)}`, 190, auditY + 18);
            doc.text(`Dinero Físico: ${formatCurrency(periodData.physical_balance)}`, 190, auditY + 30);

            const diff = parseFloat(periodData.difference) || 0;
            const diffText = diff === 0 ? 'CUADRADO ($0.00)' : (diff > 0 ? `SOBRANTE DE +${formatCurrency(diff)}` : `FALTANTE DE ${formatCurrency(diff)}`);
            const diffColor = diff === 0 ? '#059669' : '#dc2626';

            doc.font('Helvetica-Bold').fillColor(diffColor);
            doc.text(`RESULTADO: ${diffText}`, 360, auditY + 18, { width: 190 });
            doc.font('Helvetica').fontSize(7.5).fillColor('#64748b');
            doc.text('Diferencia registrada en el cierre', 360, auditY + 30);

            currentY = auditY + 50;
            doc.y = currentY;
            doc.moveDown(1.5);
        } else {
            doc.moveDown(2);
        }

        // Función para dibujar una tabla de resumen simple (solo dos columnas: Concepto y Monto)
        const drawConceptSummaryTable = (title, dataMap, isIncome) => {
            // Check page space
            if (doc.y > 680) {
                doc.addPage();
                currentY = 40;
            } else {
                currentY = doc.y;
            }

            const total = Object.values(dataMap).reduce((acc, val) => acc + val, 0);

            doc.rect(30, currentY, 260, 18).fill(isIncome ? '#10b981' : '#ef4444');
            doc.fillColor('#ffffff').fontSize(8).font('Helvetica-Bold').text(title, 40, currentY + 5, { width: 240 });
            currentY += 18;

            let isPair = false;
            for (const [concept, amount] of Object.entries(dataMap)) {
                if (doc.y > 780) {
                    doc.addPage();
                    currentY = 40;
                }
                if (isPair) doc.rect(30, currentY, 260, 16).fill('#f8fafc');
                else doc.rect(30, currentY, 260, 16).fill('#ffffff');
                doc.stroke('#e2e8f0');
                
                doc.fillColor('#1e293b').fontSize(8).font('Helvetica');
                doc.text(concept, 35, currentY + 4, { width: 160 });
                doc.text(formatCurrency(amount), 200, currentY + 4, { width: 85, align: 'right' });
                currentY += 16;
                isPair = !isPair;
            }

            // Total row
            doc.rect(30, currentY, 260, 16).fill('#e2e8f0');
            doc.fillColor('#1e293b').font('Helvetica-Bold');
            doc.text('TOTAL', 35, currentY + 4, { width: 160 });
            doc.fillColor(isIncome ? '#059669' : '#dc2626');
            doc.text(formatCurrency(total), 200, currentY + 4, { width: 85, align: 'right' });
            currentY += 25; // Add spacing below the table
        };

        // Draw the two tables side by side or sequentially
        const startYConcepts = doc.y;
        
        // Draw Incomes on the left
        let maxLeftY = 0;
        doc.y = startYConcepts;
        drawConceptSummaryTable('INGRESOS POR CONCEPTO - CAJA + BANCOS', incomeConceptTotals, true);
        maxLeftY = currentY;

        // Draw Expenses on the right
        currentY = startYConcepts;
        
        const drawRightConceptSummaryTable = (title, dataMap, isIncome) => {
            const rightX = 305;
            const total = Object.values(dataMap).reduce((acc, val) => acc + val, 0);

            doc.rect(rightX, currentY, 260, 18).fill(isIncome ? '#10b981' : '#ef4444');
            doc.fillColor('#ffffff').fontSize(8).font('Helvetica-Bold').text(title, rightX + 10, currentY + 5, { width: 240 });
            currentY += 18;

            let isPair = false;
            for (const [concept, amount] of Object.entries(dataMap)) {
                if (isPair) doc.rect(rightX, currentY, 260, 16).fill('#f8fafc');
                else doc.rect(rightX, currentY, 260, 16).fill('#ffffff');
                doc.stroke('#e2e8f0');
                
                doc.fillColor('#1e293b').fontSize(8).font('Helvetica');
                doc.text(concept, rightX + 5, currentY + 4, { width: 160 });
                doc.text(formatCurrency(amount), rightX + 170, currentY + 4, { width: 85, align: 'right' });
                currentY += 16;
                isPair = !isPair;
            }

            // Total row
            doc.rect(rightX, currentY, 260, 16).fill('#e2e8f0');
            doc.fillColor('#1e293b').font('Helvetica-Bold');
            doc.text('TOTAL', rightX + 5, currentY + 4, { width: 160 });
            doc.fillColor(isIncome ? '#059669' : '#dc2626');
            doc.text(formatCurrency(total), rightX + 170, currentY + 4, { width: 85, align: 'right' });
            currentY += 25;
        };

        drawRightConceptSummaryTable('EGRESOS POR CATEGORÍA - CAJA + BANCOS', expenseCategoryTotals, false);
        
        // Reset Y to the max of both sides
        doc.y = Math.max(maxLeftY, currentY);
        doc.moveDown(1.5);

        // --- Sección de Cuentas por Cobrar (Cartera Vencida Desglosada) ---
        currentY = doc.y;
        if (currentY > 650) {
            doc.addPage();
            currentY = 40;
        }

        doc.rect(30, currentY, 535, 18).fill('#b45309'); // Color marrón/naranja
        doc.fillColor('#ffffff').fontSize(9).font('Helvetica-Bold').text('RESUMEN DE CUENTAS POR COBRAR AL CORTE', 40, currentY + 5);
        currentY += 18;

        const drawReceivableRow = (label, amount, isTotal = false) => {
            doc.rect(30, currentY, 535, 16).stroke('#e2e8f0');
            if (isTotal) doc.rect(30, currentY, 535, 16).fill('#fffbeb');
            doc.fillColor('#1e293b').fontSize(8).font(isTotal ? 'Helvetica-Bold' : 'Helvetica').text(label, 40, currentY + 4);
            doc.fillColor(isTotal ? '#b45309' : '#1e293b').text(formatCurrency(amount), 440, currentY + 4, { width: 110, align: 'right' });
            currentY += 16;
        };

        // Facturas pendientes
        drawReceivableRow('Facturas de Agua por Cobrar (Consumo/Multas/Rubros)', accountsReceivableDetails.pendingInvoices);

        // Convenios pendientes por concepto
        let agreementsTotal = 0;
        const pendingByConcept = new Map();
        const conceptName = value => normalizeIncomeKey(String(value || 'Otros').trim().replace(/\s+/g, ' ').normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
        accountsReceivableDetails.pendingAgreements.forEach(arg => {
            const amt = parseFloat(arg.total) || 0;
            agreementsTotal += amt;
            const normName = conceptName(arg.description);
            pendingByConcept.set(normName, (pendingByConcept.get(normName) || 0) + amt);
        });
        for (const [concept, amount] of pendingByConcept) drawReceivableRow(`${concept} por cobrar`, amount);

        const totalReceivables = Number(accountsReceivableDetails.pendingInvoices) + agreementsTotal;
        drawReceivableRow('TOTAL DE CUENTAS POR COBRAR (DEUDA VIVA)', totalReceivables, true);
        
        doc.y = currentY + 15;
        let ySign = doc.y;
        if (ySign > 680) {
            doc.addPage();
            ySign = 50;
        }

        doc.strokeColor('#cbd5e1').lineWidth(1);
        
        // Vamos a buscar al presidente, tesorero y secretaria en boardMembers
        const president = boardMembers.find(bm => bm.role.toLowerCase().includes('presi'))?.member_name || '';
        const treasurer = boardMembers.find(bm => bm.role.toLowerCase().includes('teso'))?.member_name || '';
        const secretary = boardMembers.find(bm => bm.role.toLowerCase().includes('secre'))?.member_name || '';

        // Títulos de firma
        doc.fillColor('#475569').fontSize(9).font('Helvetica-Bold');
        
        // Firma Presidente (Izquierda)
        doc.moveTo(40, ySign + 50).lineTo(240, ySign + 50).stroke();
        doc.text('FIRMA PRESIDENTE', 40, ySign + 55, { width: 200, align: 'center' });
        doc.font('Helvetica').fontSize(8);
        if (president) {
            doc.text(president.toUpperCase(), 40, ySign + 68, { width: 200, align: 'center' });
        }
        doc.text(`Directiva: ${administrationName || '2026-2028'}`, 40, ySign + (president ? 78 : 68), { width: 200, align: 'center' });

        // Firma Tesorero (Derecha)
        doc.font('Helvetica-Bold').fontSize(9);
        doc.moveTo(355, ySign + 50).lineTo(555, ySign + 50).stroke();
        doc.text('FIRMA TESORERO', 355, ySign + 55, { width: 200, align: 'center' });
        doc.font('Helvetica').fontSize(8);
        if (treasurer) {
            doc.text(treasurer.toUpperCase(), 355, ySign + 68, { width: 200, align: 'center' });
        }
        doc.text(`Directiva: ${administrationName || '2026-2028'}`, 355, ySign + (treasurer ? 78 : 68), { width: 200, align: 'center' });

        // Si hay secretaria, podemos ponerla en el centro más abajo
        if (secretary) {
            ySign += 95;
            if (ySign > 720) {
                doc.addPage();
                ySign = 50;
            }
            doc.font('Helvetica-Bold').fontSize(9);
            doc.moveTo(197, ySign + 50).lineTo(397, ySign + 50).stroke();
            doc.text('FIRMA SECRETARIA', 197, ySign + 55, { width: 200, align: 'center' });
            doc.font('Helvetica').fontSize(8);
            doc.text(secretary.toUpperCase(), 197, ySign + 68, { width: 200, align: 'center' });
            doc.text(`Directiva: ${administrationName || '2026-2028'}`, 197, ySign + 78, { width: 200, align: 'center' });
        }

        // Las facturas conservan su mes facturado; los otros cobros se detallan
        // por movimiento, sin inventar un período facturado.
        const monthKey = value => {
            if (typeof value === 'string' && /^\d{4}-\d{2}/.test(value)) return value.slice(0, 7);
            const date = new Date(value);
            if (Number.isNaN(date.getTime())) return 'SIN-MES';
            return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
        };
        const monthLabel = key => {
            const names = ['ENERO','FEBRERO','MARZO','ABRIL','MAYO','JUNIO','JULIO','AGOSTO','SEPTIEMBRE','OCTUBRE','NOVIEMBRE','DICIEMBRE'];
            const match = /^(\d{4})-(\d{2})$/.exec(key || '');
            return match ? `${match[1]}-${names[Number(match[2]) - 1]}` : 'SIN MES ASIGNADO';
        };
        const addAmount = (map, key, amount) => map.set(key, (map.get(key) || 0) + Number(amount || 0));
        const drawMonthlyAnnex = (title, columns, rows, totalColumn, options = {}) => {
            doc.addPage();
            let y = 40;
            const header = () => {
                doc.font('Helvetica-Bold').fontSize(11).fillColor('#1e293b').text(title,30,y,{width:535});
                y = doc.y + 12;
                if (options.note) {
                    doc.font('Helvetica').fontSize(8).fillColor('#475569').text(options.note,30,y,{width:535});
                    y = doc.y + 12;
                }
                doc.rect(30,y,535,24).fill('#1d4ed8');
                let x = 30;
                for (const column of columns) {
                    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(7.5)
                        .text(column.label,x + 5,y + 8,{width:column.width - 10,align:column.align || 'left'});
                    x += column.width;
                }
                y += 24;
            };
            header();
            if (!rows.length) {
                doc.rect(30,y,535,24).stroke('#e2e8f0');
                doc.fillColor('#64748b').font('Helvetica').fontSize(8).text('SIN MOVIMIENTOS EN EL PERÍODO',35,y + 8,{width:525,align:'center'});
                y += 24;
            }
            rows.forEach((row,index) => {
                doc.font('Helvetica').fontSize(7.5);
                const rowHeight = Math.max(20, ...columns.map(column =>
                    doc.heightOfString(String(column.money ? formatCurrency(row[column.key]) : (row[column.key] ?? '')),
                        {width:column.width - 10}) + 12));
                if (y + rowHeight > 760) { doc.addPage(); y=40; header(); }
                doc.rect(30,y,535,rowHeight).fill(index % 2 ? '#f8fafc' : '#ffffff').stroke('#e2e8f0');
                let x = 30;
                for (const column of columns) {
                    const raw = row[column.key];
                    const value = column.money ? formatCurrency(raw) : raw;
                    doc.fillColor('#334155').font('Helvetica').fontSize(7.5)
                        .text(String(value ?? ''),x + 5,y + 6,{width:column.width - 10,align:column.align || 'left'});
                    x += column.width;
                }
                y += rowHeight;
            });
            for (const subtotal of options.subtotals || []) {
                if (y + 22 > 760) { doc.addPage(); y=40; header(); }
                doc.rect(30,y,535,22).fill('#f1f5f9');
                doc.fillColor('#1e293b').font('Helvetica-Bold').fontSize(8)
                    .text(subtotal.label,35,y + 7,{width:390});
                doc.text(formatCurrency(subtotal.amount),430,y + 7,{width:125,align:'right'});
                y += 22;
            }
            if (totalColumn) {
                const total = rows.reduce((sum,row) => sum + Number(row[totalColumn] || 0),0);
                if (y + 22 > 760) { doc.addPage(); y=40; header(); }
                doc.rect(30,y,535,22).fill('#e2e8f0');
                doc.fillColor('#1e293b').font('Helvetica-Bold').fontSize(8).text(options.totalLabel || 'TOTAL DEL ANEXO',35,y + 7,{width:390});
                doc.text(formatCurrency(total),430,y + 7,{width:125,align:'right'});
            }
        };

        const incomeRows = incomeAnnexes.invoiceRows.map(row => ({
            ...row,
            month: row.month === 'SIN-MES' ? 'SIN MES FACTURADO REGISTRADO' : monthLabel(row.month)
        }));

        const monthlyExpenses = new Map();
        for (const expense of expenses.filter(e => !(e.payment_method==='cash' && e.account_id))) {
            const rawDate = expense.trans_date;
            const parsedDate = rawDate == null ? null : new Date(rawDate);
            const day = typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(rawDate)
                ? rawDate.slice(0, 10)
                : parsedDate && !Number.isNaN(parsedDate.getTime())
                    ? `${parsedDate.getFullYear()}-${String(parsedDate.getMonth() + 1).padStart(2, '0')}-${String(parsedDate.getDate()).padStart(2, '0')}`
                    : 'SIN FECHA';
            const key = JSON.stringify([day, expense.type || 'Sin categoría',
                String(expense.source_dest || '').trim() || 'Sin descripción']);
            addAmount(monthlyExpenses,key,expense.amount);
        }
        const expenseRows = [...monthlyExpenses.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([key,total])=>{
            const [day,category,description] = JSON.parse(key);
            const date = /^\d{4}-\d{2}-\d{2}$/.test(day) ? `${monthLabel(day.slice(0, 7))}-${day.slice(8, 10)}` : day;
            return {date,category,description,total};
        });

        const monthlyTransfers = new Map();
        for (const transfer of expenses.filter(e => e.payment_method==='cash' && e.account_id)) {
            const destination = transfer.bank_name || 'Cuenta bancaria';
            const description = String(transfer.source_dest || '').trim() || 'Sin descripción';
            const key = JSON.stringify([monthKey(transfer.trans_date),transfer.account_id,destination,description]);
            addAmount(monthlyTransfers,key,transfer.amount);
        }
        const transferRows = [...monthlyTransfers.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([key,total])=>{
            const [month,,destination,description] = JSON.parse(key);
            return {month:monthLabel(month),destination,description,total};
        });

        if (Math.abs(incomeRows.reduce((sum,row)=>sum+row.total,0) + incomeAnnexes.otherTotal - balances.global.incomes) > 0.005 ||
            Math.abs(expenseRows.reduce((sum,row)=>sum+row.total,0) - balances.global.expenses) > 0.005) {
            throw new Error('No se puede emitir el integral: los anexos mensuales no concilian con el resumen');
        }

        drawMonthlyAnnex('ANEXO 1A - FACTURAS COBRADAS POR MES FACTURADO',[
            {key:'month',label:'MES FACTURADO',width:365},
            {key:'total',label:'TOTAL COBRADO DE FACTURAS',width:170,align:'right',money:true}
        ],incomeRows,'total',{
            note:'Facturas cobradas durante el período consultado, agrupadas por el mes de la factura. Una factura de septiembre cobrada en octubre permanece en septiembre. Los convenios y extraordinarios se presentan en el anexo 1B.',
            totalLabel:'TOTAL COBRADO DE FACTURAS'
        });
        const collectedRows = incomeAnnexes.detailRows.map(row => {
            const account = bankAccounts.find(item => String(item.account_id) === String(row.accountId));
            const destination = row.accountId
                ? `${row.bankName || 'Banco'}\n${account?.account_number || `Cuenta #${row.accountId}`}`
                : 'Caja (efectivo)';
            const type = row.column === 'agreements' ? 'Convenio / deuda' : row.column==='advances'?'Anticipo de socio':'Extraordinario';
            const identifier = `${row.column === 'agreements' ? 'DP' : row.column==='advances'?'ANT/IE':'IE'}-${row.movementId ?? '?'}`;
            const concept = [row.concept, row.payer ? `Socio: ${row.payer}` : '',
                row.reference ? `Ref.: ${row.reference}` : ''].filter(Boolean).join('\n');
            return {date:formatDate(row.date).slice(0,10),type:`${type}\n${identifier}`,concept,destination,total:row.total};
        });
        drawMonthlyAnnex('ANEXO 1B - CONVENIOS, EXTRAORDINARIOS Y ANTICIPOS',[
            {key:'date',label:'FECHA COBRO',width:75},
            {key:'type',label:'TIPO / REGISTRO',width:90},
            {key:'concept',label:'CONCEPTO / SOCIO / REFERENCIA',width:205},
            {key:'destination',label:'DESTINO',width:90},
            {key:'total',label:'IMPORTE',width:75,align:'right',money:true}
        ],collectedRows,'total',{
            note:`Un registro por cobro recibido durante el período. La fecha corresponde al cobro, no al mes facturado. DP identifica un pago de convenio/deuda e IE un ingreso extraordinario. Conciliación: facturas (1A) ${formatCurrency(incomeAnnexes.totals.invoices)} + este detalle ${formatCurrency(incomeAnnexes.otherTotal)} = ingresos globales ${formatCurrency(balances.global.incomes)}.`,
            subtotals:[
                {label:'SUBTOTAL CONVENIOS / DEUDA',amount:incomeAnnexes.totals.agreements},
                {label:'SUBTOTAL EXTRAORDINARIOS',amount:incomeAnnexes.totals.extraordinary},
                {label:'SUBTOTAL ANTICIPOS RECIBIDOS',amount:incomeAnnexes.totals.advances}
            ],
            totalLabel:'TOTAL OTROS MOVIMIENTOS RECIBIDOS'
        });
        drawMonthlyAnnex('ANEXO 2 - EGRESOS POR MES Y CATEGORÍA',[
            {key:'date',label:'FECHA',width:105},
            {key:'category',label:'CATEGORÍA',width:140},
            {key:'description',label:'DESCRIPCIÓN',width:195},
            {key:'total',label:'TOTAL',width:95,align:'right',money:true}
        ],expenseRows,'total');
        drawMonthlyAnnex('ANEXO 3 - TRASPASOS INTERNOS POR MES',[
            {key:'month',label:'MES',width:105},
            {key:'destination',label:'CUENTA DE DESTINO',width:140},
            {key:'description',label:'DESCRIPCIÓN',width:195},
            {key:'total',label:'TOTAL',width:95,align:'right',money:true}
        ],transferRows,'total');
        const receivableRows = periodSnapshot?.receivables || (!periodData
            ? await require('../models/receivablesModel').getReceivables(resolvedEndDate) : []);
        const monthlyReceivables = new Map();
        for (const item of receivableRows) {
            const month = item.billing_month || 'SIN-MES';
            const type = item.invoice_id ? 'Factura' : conceptName(item.description);
            addAmount(monthlyReceivables,`${month}|${type}`,item.total_debt);
        }
        const receivableSummary = [...monthlyReceivables.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([key,total])=>{
            const [month,...type] = key.split('|');
            return {month:monthLabel(month),type:type.join('|'),total};
        });
        drawMonthlyAnnex('ANEXO 4 - CUENTAS POR COBRAR POR MES AL CORTE',[
            {key:'month',label:'MES FACTURADO',width:150},
            {key:'type',label:'TIPO DE DEUDA',width:255},
            {key:'total',label:'SALDO PENDIENTE',width:130,align:'right',money:true}
        ],receivableSummary,'total');

        // Footer numerado
        drawMonthlyAnnex('ANEXO 5 - ANTICIPOS DISPONIBLES AL CORTE',[
            {key:'user_name',label:'SOCIO',width:405},
            {key:'balance',label:'SALDO A FAVOR',width:130,align:'right',money:true}
        ],data.advanceBalances || [],'balance',{
            note:'Dinero recibido y aún no aplicado ni devuelto. Es saldo a favor del socio, no una factura futura ni ingreso ganado por consumo. Aplicar un anticipo no vuelve a ingresar dinero a caja.',
            totalLabel:'TOTAL SALDOS A FAVOR'
        });

        const pageCount = doc.bufferedPageRange().count;
        for (let i = 0; i < pageCount; i++) {
            doc.switchToPage(i);
            doc.fontSize(8).fillColor('#94a3b8').text(`Página ${i + 1} de ${pageCount}`, 30, 800, { align: 'center' });
        }

        doc.end();
    } catch (err) {
        next(err);
    }
};

module.exports = {
    getComprehensivePdf
};
