const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { buildPoolConfig, isProductionConfigured, normalizeDbEnv } = require('../src/config/dbConfig');
const { resolveEnvPath } = require('../src/config/loadEnv');
const { app, request, tokenFor } = require('./helpers/testApp');

test('buildPoolConfig usa puerto 3306 y sin SSL para localhost por defecto', () => {
  const config = buildPoolConfig({ DB_HOST: 'localhost', DB_USER: 'root', DB_NAME: 'erpagua_local' });
  assert.equal(config.host, 'localhost');
  assert.equal(config.port, 3306);
  assert.equal(config.ssl, undefined);
});

test('buildPoolConfig activa SSL y puerto 4000 por defecto para hosts remotos (TiDB Cloud)', () => {
  const config = buildPoolConfig({ DB_HOST: 'gateway01.us-east-1.prod.aws.tidbcloud.com', DB_NAME: 'erpagua' });
  assert.equal(config.port, 4000);
  assert.deepEqual(config.ssl, { minVersion: 'TLSv1.2', rejectUnauthorized: true });
});

test('buildPoolConfig respeta DB_SSL=false para MySQL en red local sin TLS', () => {
  const config = buildPoolConfig({
    DB_HOST: '192.168.1.50',
    DB_SSL: 'false',
    DB_NAME: 'erpagua_prod'
  });
  assert.equal(config.host, '192.168.1.50');
  assert.equal(config.port, 3306);
  assert.equal(config.ssl, undefined);
});

test('buildPoolConfig hereda conexion principal en produccion y solo cambia DB_PROD_NAME', () => {
  const env = {
    DB_HOST: 'localhost',
    DB_PORT: '3306',
    DB_USER: 'root',
    DB_PASSWORD: 'secret',
    DB_NAME: 'yakugest_pruebas',
    DB_PROD_NAME: 'yakugest_prod'
  };
  assert.equal(isProductionConfigured(env), true);
  const prodConfig = buildPoolConfig(env, 'produccion');
  assert.equal(prodConfig.host, 'localhost');
  assert.equal(prodConfig.port, 3306);
  assert.equal(prodConfig.user, 'root');
  assert.equal(prodConfig.password, 'secret');
  assert.equal(prodConfig.database, 'yakugest_prod');
});

test('isProductionConfigured es false si no se define DB_PROD_NAME ni DB_PROD_HOST', () => {
  assert.equal(isProductionConfigured({ DB_HOST: 'localhost', DB_NAME: 'erpagua_local' }), false);
  assert.equal(normalizeDbEnv('PRODUCCION'), 'produccion');
  assert.equal(normalizeDbEnv('cualquier_cosa'), 'pruebas');
});

test('resolveEnvPath prioriza ENV_FILE, luego DOTENV_CONFIG_PATH y sino null', () => {
  const cwd = path.resolve('/repo/Back');
  assert.equal(resolveEnvPath({ ENV_FILE: '.env.produccion', DOTENV_CONFIG_PATH: '.env.pruebas' }, cwd), path.resolve(cwd, '.env.produccion'));
  assert.equal(resolveEnvPath({ DOTENV_CONFIG_PATH: '.env.pruebas' }, cwd), path.resolve(cwd, '.env.pruebas'));
  assert.equal(resolveEnvPath({}, cwd), null);
});

test('login a produccion sin DB_PROD_NAME configurado responde 503 claro', async () => {
  const prevProdName = process.env.DB_PROD_NAME;
  const prevProdHost = process.env.DB_PROD_HOST;
  delete process.env.DB_PROD_NAME;
  delete process.env.DB_PROD_HOST;
  try {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'x', dbEnv: 'produccion' });
    assert.equal(res.status, 503);
    assert.match(res.body.message, /DB_PROD_NAME/i);
  } finally {
    if (prevProdName !== undefined) process.env.DB_PROD_NAME = prevProdName;
    if (prevProdHost !== undefined) process.env.DB_PROD_HOST = prevProdHost;
  }
});

test('token emitido para pruebas es rechazado si la peticion pide produccion', async () => {
  const tokenPruebas = tokenFor('admin', { db_env: 'pruebas' });
  const res = await request(app)
    .get('/api/users')
    .set('Authorization', `Bearer ${tokenPruebas}`)
    .set('X-Db-Env', 'produccion');
  assert.equal(res.status, 401);
});
