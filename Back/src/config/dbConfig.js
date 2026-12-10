/**
 * Normaliza el identificador de entorno de base de datos ('pruebas' o 'produccion').
 */
function normalizeDbEnv(value) {
  const normalized = String(value || '').trim().toLowerCase();
  if (normalized === 'produccion' || normalized === 'prod') {
    return 'produccion';
  }
  return 'pruebas';
}

/**
 * Indica si existe al menos el nombre de BDD o host configurado para producción.
 */
function isProductionConfigured(env = process.env) {
  return Boolean((env.DB_PROD_NAME || env.DB_PROD_HOST || '').trim());
}

/**
 * Construye la configuración del pool MySQL/TiDB para 'pruebas' o 'produccion'.
 * En 'produccion', hereda host, puerto, usuario, contraseña y SSL de la conexión principal
 * cuando las variables DB_PROD_* no se especifican, cambiando únicamente la base de datos.
 */
function buildPoolConfig(env = process.env, targetEnv = 'pruebas') {
  const isProd = normalizeDbEnv(targetEnv) === 'produccion';
  const pick = (prodKey, baseKey, fallback = '') => {
    if (isProd) {
      const prodVal = env[prodKey];
      if (prodVal !== undefined && String(prodVal).trim() !== '') {
        return String(prodVal).trim();
      }
    }
    const baseVal = env[baseKey];
    return baseVal !== undefined && String(baseVal).trim() !== '' ? String(baseVal).trim() : fallback;
  };

  const host = pick('DB_PROD_HOST', 'DB_HOST', 'localhost');
  const user = pick('DB_PROD_USER', 'DB_USER', 'root');
  const password = pick('DB_PROD_PASSWORD', 'DB_PASSWORD', '');
  const database = pick('DB_PROD_NAME', 'DB_NAME', 'erp_agua_demo');
  const isCloudDB = host !== 'localhost' && host !== '127.0.0.1';

  const sslRaw = pick('DB_PROD_SSL', 'DB_SSL', '').toLowerCase();
  const useSsl = sslRaw === 'true' ? true : sslRaw === 'false' ? false : isCloudDB;
  const rawPort = pick('DB_PROD_PORT', 'DB_PORT', '');
  const port = Number(rawPort) || (useSsl ? 4000 : 3306);

  return {
    host,
    user,
    password,
    database,
    port,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    decimalNumbers: true,
    dateStrings: false,
    supportBigNumbers: true,
    bigNumberStrings: false,
    ssl: useSsl ? { minVersion: 'TLSv1.2', rejectUnauthorized: true } : undefined
  };
}

module.exports = { buildPoolConfig, isProductionConfigured, normalizeDbEnv };
