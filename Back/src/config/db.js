// Configuración de la base de datos (MySQL Pool por entorno usando AsyncLocalStorage)
const { AsyncLocalStorage } = require('async_hooks');
const mysql = require('mysql2/promise');
const { buildPoolConfig, isProductionConfigured, normalizeDbEnv } = require('./dbConfig');

const dbEnvStorage = new AsyncLocalStorage();
const pools = {
  pruebas: mysql.createPool(buildPoolConfig(process.env, 'pruebas')),
  produccion: null
};
const verifiedEnvs = new Set();

function getCurrentDbEnv() {
  return dbEnvStorage.getStore() || 'pruebas';
}

function runWithDbEnv(envName, fn) {
  return dbEnvStorage.run(normalizeDbEnv(envName), fn);
}

function getPoolForEnv(envName = getCurrentDbEnv()) {
  const normalized = normalizeDbEnv(envName);
  if (normalized === 'produccion') {
    if (!isProductionConfigured(process.env)) {
      const error = new Error('Base de datos de producción no configurada. Define DB_PROD_NAME en Back/.env.');
      error.status = 503;
      throw error;
    }
    if (!pools.produccion) {
      pools.produccion = mysql.createPool(buildPoolConfig(process.env, 'produccion'));
    }
    return pools.produccion;
  }
  return pools.pruebas;
}

async function verifySchemaWithPool(targetPool) {
  const {
    assertAccountingSchema,
    assertMembershipSchema,
    assertAttendanceLateSchema,
    assertAdvancesSchema,
    assertHistoricalDebtorsSchema
  } = require('../utils/databaseSchema');

  const connection = await targetPool.getConnection();
  try {
    await assertAccountingSchema(connection);
    await assertMembershipSchema(connection);
    await assertAttendanceLateSchema(connection);
    await assertAdvancesSchema(connection);
    await assertHistoricalDebtorsSchema(connection);
  } finally {
    connection.release();
  }
}

async function ensureDbEnvSchema(envName = getCurrentDbEnv()) {
  const normalized = normalizeDbEnv(envName);
  if (verifiedEnvs.has(normalized)) {
    return;
  }
  const targetPool = getPoolForEnv(normalized);
  await verifySchemaWithPool(targetPool);
  verifiedEnvs.add(normalized);
}

const db = {
  query(...args) {
    return getPoolForEnv().query(...args);
  },
  execute(...args) {
    return getPoolForEnv().execute(...args);
  },
  getConnection(...args) {
    return getPoolForEnv().getConnection(...args);
  },
  async end() {
    await pools.pruebas.end();
    if (pools.produccion) {
      await pools.produccion.end();
    }
  },
  getCurrentDbEnv,
  runWithDbEnv,
  getPoolForEnv,
  ensureDbEnvSchema
};

module.exports = db;
