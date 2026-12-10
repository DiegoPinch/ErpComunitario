require('./config/loadEnv');
// Configuración principal de Express robusta y ordenada
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const db = require('./config/db');
const { normalizeDbEnv } = require('./config/dbConfig');

const app = express();

// Middlewares globales
app.use(cors()); // Permite peticiones desde cualquier origen
app.use(express.json()); // Parseo de JSON
app.use(morgan('dev')); // Logs de peticiones
app.use((req, res, next) => {
  const rawEnv = (req.body && req.body.dbEnv) || req.headers['x-db-env'] || 'pruebas';
  return db.runWithDbEnv(normalizeDbEnv(rawEnv), next);
});

// Rutas públicas
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/portal', require('./routes/publicPortalRoutes'));

// Protegemos todas las rutas siguientes con JWT
const auth = require('./middlewares/auth');
app.use(auth.authenticateToken);

// Rutas (protegidas)
app.use('/api/users', require('./routes/usersRoutes'));
app.use('/api/meters', require('./routes/metersRoutes'));
app.use('/api/meter-history', require('./routes/meterHistoryRoutes'));
app.use('/api/readings', require('./routes/readingsRoutes'));
app.use('/api/rates', require('./routes/ratesRoutes'));
app.use('/api/invoices', require('./routes/invoicesRoutes'));
app.use('/api/additional-concepts', require('./routes/additionalConceptsRoutes'));
app.use('/api/expense-categories', require('./routes/expenseCategoryRoutes'));
app.use('/api/invoice-concepts', require('./routes/invoiceConceptRoutes'));
app.use('/api/payments', require('./routes/paymentsRoutes'));
app.use('/api/advances', require('./routes/advancesRoutes'));
app.use('/api/meetings', require('./routes/meetingsRoutes'));
app.use('/api/attendance', require('./routes/attendanceRoutes'));
app.use('/api/fine-configurations', require('./routes/fineConfigurationsRoutes'));
app.use('/api/board-members', require('./routes/boardMembersRoutes'));
app.use('/api/administrations', require('./routes/administrationsRoutes'));
app.use('/api/system-users', require('./routes/systemUsersRoutes'));
app.use('/api/dashboard', require('./routes/dashboardRoutes'));
app.use('/api/financial', require('./routes/financialRoutes'));
app.use('/api/payment-agreements', require('./routes/paymentAgreementsRoutes'));
app.use('/api/accounting-periods', require('./routes/accountingPeriodsRoutes'));
app.use('/api/inventory', require('./routes/inventoryRoutes'));
app.use('/api/reports', require('./routes/reportsRoutes'));
app.use('/api/other-incomes', require('./routes/otherIncomesRoutes'));
app.use('/api/bank-accounts', require('./routes/bankAccountsRoutes'));
app.use('/api/backup', require('./routes/backupRoutes'));

// Cualquier ruta /api desconocida responde JSON 404
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Ruta no encontrada' });
});

// En instalación local, servir el Frontend compilado desde el mismo servidor si existe
const frontDistDir = path.resolve(__dirname, '..', '..', 'Front', 'dist', 'Front', 'browser');
const frontIndexFile = path.join(frontDistDir, 'index.html');
if (process.env.SERVE_FRONTEND !== 'false' && fs.existsSync(frontIndexFile)) {
  app.use(express.static(frontDistDir));
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api')) {
      return res.sendFile(frontIndexFile);
    }
    return next();
  });
}

// Manejo de rutas no encontradas
app.use((req, res, next) => {
  res.status(404).json({ error: 'Ruta no encontrada' });
});

// Manejo de errores global
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(err.status || 500).json({ error: err.message || 'Error interno del servidor' });
});

module.exports = app;
