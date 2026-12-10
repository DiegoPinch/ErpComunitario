const path = require('path');
const dotenv = require('dotenv');

/**
 * Resuelve la ruta del archivo .env a cargar según ENV_FILE o DOTENV_CONFIG_PATH.
 */
function resolveEnvPath(env = process.env, cwd = process.cwd()) {
  const customFile = (env.ENV_FILE || env.DOTENV_CONFIG_PATH || '').trim();
  return customFile ? path.resolve(cwd, customFile) : null;
}

function loadEnv() {
  const envPath = resolveEnvPath();
  if (envPath) {
    return dotenv.config({ path: envPath });
  }
  return dotenv.config();
}

loadEnv();

module.exports = { loadEnv, resolveEnvPath };
