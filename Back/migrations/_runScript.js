// Ejecuta un script run-*-migration.js existente contra la base indicada (solo local).
const { spawnSync } = require('node:child_process');
const path = require('node:path');

module.exports = ({ database, backDir, settings }, script) => {
  const result = spawnSync(process.execPath, [path.join(backDir, 'scripts', script), `--database=${database}`, '--apply'], {
    cwd: backDir,
    encoding: 'utf8',
    env: {
      ...process.env,
      DB_HOST: settings.host, DB_PORT: String(settings.port), DB_USER: settings.user,
      DB_PASSWORD: settings.password, DB_NAME: database
    }
  });
  if (result.status !== 0) throw new Error(`${script} falló:\n${result.stdout}\n${result.stderr}`);
};

